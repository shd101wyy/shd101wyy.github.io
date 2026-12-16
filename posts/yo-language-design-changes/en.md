---
title: How Yo Changed When I Stopped Writing Code Myself
date: 2026-12-15
updated: 2026-12-16
tags: [programming-languages, yo]
description: Yo went from v0.1.0 to v0.2.88 in nine months. The syntax, memory model, macros, handlers and verifier all changed once a model started writing the code.
---
> NOTE: This article was written at Yo version v0.2.88, which is still in development and immature. The language is still evolving, and features may change in the future.

Yo has changed a lot since my last blog post, [My Story with Programming Languages](https://shd101wyy.github.io/blog/my-story-with-programming-languages/). That was in March, when Yo was at v0.1.0. It is at v0.2.88 now, with roughly 2,500 commits in between, and along the way I overturned some of the decisions I had been happiest with. This post is about the new decisions and why I made them.

Most of them come down to one thing: the person writing the code changed.

I have been using GitHub Copilot since it launched, and in 2025 it gained an agent mode. Since then the models have become better at writing code than I am. When Claude Opus 4.6 came out I was, honestly, astonished. And I have to admit what followed. The more capable they got, the less code I wrote myself. Today I do not hand-write code at all. I do not even review it. A model writes the code, another model reads it, and I provide the high-level guidance and make the important decisions.

That is a strange thing to say about a programming language, and I did not expect it to matter as much as it does.

When I wrote Yo myself, "easy" meant less typing. When a model writes it, easy means something else. A model has no memory of the project: each time it reads a file, it knows only what the file says, so everything that matters has to be in the file. A model has also read a great deal of code in other languages, so when Yo looks like one of them but behaves differently, it writes the other language. And a model believes a green tick. A person learns to doubt a passing test suite. A model reads "all tests passed" and moves on.

So an LLM-friendly language, to me, is one that is explicit, without ambiguity, and one whose tools tell the truth about what they checked. I also care that the code a model writes is correct, and that changed my own job. I no longer give the model code. I give it intent: what the program is supposed to do. The language has to turn that statement into something a computer can check.

That is the idea behind Yo's slogan: "Written by models. Checked by the compiler. Auditable by people."

Here are the changes, in roughly the order I made them.

## One Way to Call a Function

The first thing I changed was the syntax. In March, Yo let you call a function with or without parentheses, the way [Haskell](https://www.haskell.org/) and [Elixir](https://elixir-lang.org/) do:

```yo
some_func 1, 2, 3     // the same as
some_func(1, 2, 3)
```

(A function call is how a program says "run that named piece of code, with these inputs". The inputs are what goes inside the parentheses.)

I liked the shorter form. It made the code look tidy. It also caused ambiguity, and not only for models. Without parentheses, nothing marks where the list of inputs ends, so the compiler had to guess from commas and line breaks, and so did the reader. Here is one example from the old Yo, where `&x` meant "a reference to `x`":

```yo
&x, y          // read as &(x, y): one thing, the pair (x, y)
&(x), y        // two things
```

Another is harder to show in two lines: inside one of Yo's multi-line branches, a `return x` without parentheses took the next line as its second argument. The plan I wrote before the change put the real problem in one sentence: "Sometimes parens are required, sometimes they aren't, and which case you're in depends on context". A rule with exceptions is a rule the reader has to keep looking up.

So in May I made parentheses compulsory for every call, keywords included: `some_func(1, 2, 3)`, `return(x)`, `if(c, a, b)`. There are now only two ways to write a call: `func(...)`, and an operator next to its value, as in `a + b` or `-a`. That is it.

Models still try the old way. In September we found 194 examples in the standard library's documentation that called `import` without parentheses, such as `{ Rng } :: import "std/rand";`, months after the rule. They are caught at once:

```text
error[E0008]: paren-less function and operator calls are not supported; use parentheses
```

Then there is arithmetic. Most languages remember "multiplication before addition" from school. That rule is called operator precedence, and Yo has never had it. `1 + 2 * 3` is an error there. You have to say whether you mean `1 + (2 * 3)` or `(1 + 2) * 3`. I kept that, because a mistake should be loud. A wrong guess that runs is far more expensive than one that does not compile.

What I did change, in August, was the rule for a chain of the same operator. Before, even `1 + 2 + 3` was an error, and the way around it was worse than the rule. You could break the line after an operator, and where the operator sat decided the grouping: at the end of a line it grouped to the right, at the start of a line to the left. So reformatting a piece of code could change what it meant.

Now a chain of one operator runs left to right: `10 - 4 - 3` is `(10 - 4) - 3`. Two different operators side by side still need parentheses, and "different" is strict. `+` and `-` are different operators, so `1 + 2 - 3` does not compile either:

```text
error[E0003]: Adjacent different operators need parentheses to clarify grouping (near +).
```

There are no tiers, no "the plus family and the times family". That would be precedence by another name.

The same cleanup ended user-defined operators. Yo used to let a program invent a new operator symbol, so `**` could mean whatever a file said it meant. Nobody outside the standard library had ever defined one. Today the set of operators is fixed, and adding one is a change to the compiler.

I would like to tell you that these rules made the models much smarter. What we measured is more modest. In December we ran 29 small programming exercises through three Claude models (Haiku, Sonnet and Opus), five attempts each. With Yo's language guide loaded, no attempt mixed two operators without parentheses in 870 tries. Without the guide, about one in eight did. And the syntax is not where a model struggles with Yo in general: an audit in September counted 218 open issues, and 7 of them were parser problems. So the parentheses rule is there as much for the reader as for the writer. When there is one way to write a call, there is one way to read one.

## Values by Default, and No Garbage Collector

When you copy something, do you get a second thing, or a second name for the same thing? With a value you get a second thing: change the copy and the original is unaffected. With a reference you get a second name for one thing: change it through either name and both see the change. A photocopy against a shared link to one document.

For simplicity, Yo used to let a type be declared either way. A plain `struct(...)` was a value. One wrapped in `ref(...)` was a reference, kept alive by non-atomic reference counting, an idea I took from [Lobster](https://strlen.com/lobster/) and [Nim](https://nim-lang.org/). A reference-counted value keeps a count of the names that point at it, and frees itself when the count reaches zero. A non-atomic count is cheap to update, but only one thread may touch it:

```yo
Point :: ref(struct(
    x : i32,
    y : i32
));
```

The trouble starts when you use `Point` somewhere else. Nothing there says whether you hold a value or a reference. The plan for the change had an example I still like:

```yo
Bag :: struct(n : i32, items : ArrayList(i32));
q := p;                      // p is a Bag
q.n = i32(2);                // p.n is unchanged: the struct is a value
q.items.push(i32(7));        // p.items changed: ArrayList is a ref(struct(...))
```

The same kind of line, twice, with two different meanings. To know which you get, you have to go and look up the type.

That was only the first problem. A `match` (Yo's multi-way branch) borrowed a reference enum but consumed a value enum, so the same pattern meant different things on the two kinds. The two could not be mixed either: a `ref` and a value of the same shape were incompatible types, so generic code had to treat each kind separately. Derived equality compared contents rather than identity, which could loop forever on a circular structure. And for a reference type, every copy of a value, and the end of every value's life, updated a count.

Then there was the garbage collector. Reference counting has a known hole: two values that point at each other keep each other's count above zero forever. Yo plugged it with a small collector that walked memory from time to time and found such circles. That collector only worked inside one thread. A value it managed could not be handed to another thread, and in a language meant to use many cores, that is a heavy price to pay by default.

One way out is atomic reference counting, where several threads can update the count safely. That makes every copy slower, and you pay it whether you share across threads or not. A collector that works across threads is the other way out, and I did not like it either: it uses more memory, it pauses the program, and you can no longer tell when a value will be freed.

So I went with [Rust](https://www.rust-lang.org/)'s approach. Everything is a value by default. When you want a reference, you say so, in the type. `Box(T)` has one owner and lives on the heap. `Rc(T)` is reference counted and shared inside one thread. `Arc(T)` is the same across threads, with an atomic count. And `Weak(T)` is a handle that does not keep the value alive.

A copy is now either a plain bit copy (for small types such as numbers) or an explicit `.clone()`. For everything else, assigning a value moves it, and the old name stops working:

```yo
{ String } :: import("std/string");

Account :: struct(name : String, balance : i64);
derive(Account, Clone);

balance_of :: (fn(a : &Account) -> i64)(a.balance);
close :: (fn(a : Account) -> String)(
  match(a, { name, balance : _ } => name)
);

main :: (fn() -> unit)({
  mut(acct) := Account(name : `ada`, balance : i64(10));
  name := close(acct);         // close takes ownership of acct
  b := balance_of(&acct);      // too late
});
```

```text
error[E0901]: use of moved value: `acct`
```

The counting is something you ask for by name now, and only `Rc` and `Arc` pay for it. The compiler inserts none of it: `Rc` and `Arc` do their own counting in their ordinary `clone` and `drop` code. And since nothing is tied to one thread's collector any more, a value can cross to another thread whenever its type says that is safe.

This change removed the collector, and that has a cost I want to be clear about. A cycle of `Rc` handles now leaks. Each keeps the other alive, so neither is ever freed, and the compiler cannot warn you when you forget. The way out is to mark the back link `Weak`:

```yo
{ assert } :: import("std/assert");

main :: (fn() -> unit)({
  a := Rc.new(i32(7));
  b := Rc.clone(&a);       // a second owner of the same cell
  w := Rc.downgrade(&a);   // a weak handle: it does not keep the cell alive

  drop(b);
  drop(a);                 // the last owner is gone, so the cell is freed
  assert(w.upgrade().is_none(), "nothing left to upgrade to");
});
```

Is that a step backwards? It trades convenience for performance and clarity, and Rust made the same trade. In return, a value is freed the moment its last owner goes away, not at some later time when a collector gets around to it. I think it is worth it.

This change took the longest: fifteen releases, from v0.2.68 in late October to v0.2.82 on December 1. The old spelling is now a permanent error:

```text
error[E0009]: `ref(...)` was deleted: shared ownership is spelled `Rc(S)`, with a `RefCell` payload when handles mutate it
```

## The Borrow Checker Comes Back

Once every value has one owner, a new question shows up. How does a function use a value it does not own? It could copy the value, which is wasteful for something as large as a list. So it borrows. `&x` is a read-only borrow. `&mut x` is a borrow that may change the value. The rule for borrows is short: any number of read-only borrows may exist at once, or exactly one that may change the value, never both. And a borrow must not outlive the value it points into. The part of the compiler that enforces this is called a borrow checker.

Here is what it catches:

```yo
mut(x) := i32(1);
y := &x;          // y borrows x for reading
x = i32(2);       // changing x while y is still in use
z := y.*;
```

```text
error[E0911]: Cannot write `x` here: `y` borrows `x` with `&` and is still live, ...
```

Without the check, `y` could end up pointing at something that has been changed underneath it, or freed. The classic bugs of C.

The very first version of Yo had a borrow checker, inspired by [Austral](https://austral-lang.org/), which also makes very good use of the linear type system. My implementation back then was awful, and after I chose `ref(struct(...))` and `ref(enum(...))` for simplicity I gave it up. When I removed them, I had to find a way to manage references again.

Along the way I tried [second-class references](https://borretti.me/article/second-class-references), or mutable value semantics, as [Hylo](https://hylo-lang.org/) uses it. The idea is that a reference is never a value of its own. It exists only as a function's parameter or a local variable. Every check then stays inside one function, which is easy to implement and easy to understand.

It also walls off a great deal. A function could not return a borrow, store one in a struct, or keep one in a list, a tuple or an `Option`. So a function that wanted to hand back part of a list returned a copy of that part. A parser that wanted to say "here is the rest of your input" returned a number, an offset into it, and left the caller to find the rest. And iterators were painful, as I wrote last time: an iterator over a borrowed list, the kind every program uses, could not be returned from a function or stored in a struct. We leaned on `Rc`, on indices and on closures to get around it, and that only goes so far.

So it was natural to bring the borrow checker back, this time for good. And it came back on a different foundation from the one I had given up on.

[Rust](https://doc.rust-lang.org/book/ch10-03-lifetime-syntax.html)'s borrow checker runs on lifetimes. A lifetime is a name for a span of time. At every function call the compiler works out how the caller's spans relate to the callee's. It is an impressive piece of machinery, and it is the reason a Rust borrow error can be a page long and point far from the mistake.

A reference in Yo carries an origin instead. An origin is not a span of time. It is a set of places: the variables a reference is allowed to point into. And it is written in the type:

```yo
Pair :: struct(a : i32, b : i32);

// The result points into `p`, and never into `q`.
pick :: (fn(p : &Pair, q : &Pair) -> &(i32, p))(
  cond((p.a >= q.a) => &p.a, true => &p.b)
);

main :: (fn() -> unit)({
  mut(p) := Pair(a : i32(1), b : i32(5));
  mut(q) := Pair(a : i32(9), b : i32(9));
  r := pick(&p, &q);
  q.a = i32(0);     // fine
  p.a = i32(0);     // error[E0911]
  z := r.*;         // r is still in use after the write
});
```

Read the return type. `&(i32, p)` says "a reference to an `i32` that points into `p`". Since `q` is not in the origin, the checker knows at once that `q` may change while `r` exists and that `p` may not. There is no puzzle to solve. The answer is written down, and checking it is a matter of looking it up.

The result can also come from either of two parameters. Then the origin names both, written as a pair:

```yo
Pair :: struct(a : i32, b : i32);

// The result points into `p` or `q`, and never into `other`.
either :: (fn(p : &Pair, q : &Pair, other : &Pair) -> &(i32, (p, q)))(
  cond((p.a >= q.a) => &p.a, true => &q.b)
);

main :: (fn() -> unit)({
  mut(p) := Pair(a : i32(1), b : i32(5));
  mut(q) := Pair(a : i32(9), b : i32(9));
  mut(o) := Pair(a : i32(1), b : i32(5));
  r := either(&p, &q, &o);
  o.a = i32(0);     // fine
  q.a = i32(0);     // error[E0911]
  z := r.*;         // r is still in use after the write
});
```

The origin can also be left out. It then means every reference parameter of the function, which is safe and often too wide: in `either`, `other` could not change while `r` exists, although nothing is ever returned from it. The pair says exactly what the function does, and the caller is held to exactly that.

I chose this over Rust's regions for three reasons. The first is the principle behind most of this post, which I wrote down in October: Yo is written by LLMs, so contracts are explicit. The failure of an explicit system is a mismatch you can see in one place. The failure of an implicit one is a surprise far away. The second is that there is nothing to work out across functions. A function's signature says all it does with references, so editing its body cannot quietly change what callers are allowed to do. The third follows from the other two: an error appears on the line that breaks a declared rule.

Most of the time you will not write an origin. They are left out where the default is obvious, and the checker still verifies the default.

Whether Yo's checker accepts and rejects exactly what Rust's does is open work. The checker itself is small. Every expression with a reference type gets exactly one origin, and five functions are the only places that create one, check one or pass one along. We keep 69 pairs of programs, each loan written once in Yo and once in Rust, and run both compilers over them. Today the two disagree on three.

## No More Macros

A macro is code that writes code. You give it a piece of program text, and it hands back different text to be compiled in its place. [Clojure](https://clojure.org/) and [Elixir](https://elixir-lang.org/) have them, and Yo's were initially inspired by theirs, with the same `quote`, `unquote` and `unquote_splicing`.

They were also carrying weight. In the old Yo, `if` was a macro written in the language itself, and this was its definition:

```yo
if :: (
  fn(
    quote(condition) : Expr,
    quote(then) : Expr,
    (quote(else) : Expr) ?= quote(())
  ) -> unquote(Expr)
)(
  quote(
    cond(
      unquote(condition) => unquote(then),
      true => unquote(else)
    )
  )
);
```

That was the plan from the beginning: a language small enough that its own `if` is an ordinary definition.

In December I removed macros, in three steps from v0.2.85 to v0.2.87. A macro is hard to control. It gives too much power and freedom to the writer, and the result is code that is hard to read, hard to debug and hard to maintain, for models as much as for people. A second way to produce code is a second thing to get wrong, and a second thing a reader has to expand in their head. With a macro, the code that runs is not always the code in the file.

A few concrete problems pushed me the rest of the way. Generated code could name something the file had never imported: `derive(E, Error(...))` failed with `Variable "Display" not found`, and the error pointed into the standard library. A file marked as containing no unsafe operations could still take a memory address and read through it, because generated text did it on the file's behalf. There was a special rule for a `return` that a macro wrote inside a function with a contract. And it was slow: sixty enums, each with three variants, with derived `Clone` and `Eq` added 9.6 seconds to `yo check` on our test build, where the same sixty written by hand added 0.85 seconds.

None of this was buying much. By then neither the standard library nor the compiler defined a single macro. The mechanism survived for six definitions in five test files, each of which existed to test the mechanism. And formal verification, the next topic, wants every function body to have one definition that the verifier can read.

So `if`, `for` and `derive` are built into the compiler now. `derive` works for a fixed list of seven traits (`Copy`, `Clone`, `Eq`, `Hash`, `Ord`, `Default` and `Debug`), and anything else is an ordinary function or an `impl` written by hand. Compile-time evaluation stays. That is a different thing, and I am keeping it.

Models still try to write a macro, since Lisp and Rust have trained them to. The compiler's answer is a permanent error that says what to write instead:

```text
error[E0011]: A `quote(...)` parameter is not part of a function signature: Yo has no macro functions.
```

The real message goes on: "A new control form is a builtin, added to the compiler."

## Proofs, Not Just Tests

Formal verification is a way to prove that a program does what it claims, for every possible input, with mathematical methods. It has existed for decades, mostly in languages that needed an expert to drive it. I think the LLM era changes that: writing specs and proofs is a task a model is good at.

A test checks one example. A proof checks every input. The difference is easy to miss, so here is a function with a bug in it. It is TypeScript, and it adds up the first `count` numbers of an array:

```typescript
export function sub_sum(arr: number[], count: number): number {
    let sum = 0;
    for (let i = 0; i < count; ++i) {
        sum += arr[i];
    }
    return sum;
}
```

Here is a test that runs every line of it and passes:

```typescript
import { sub_sum } from './sub_sum';

it("sub_sum test", function() {
  const arr = [1, 2, 3, 4, 5];
  expect(sub_sum(arr, 3)).toBe(6);
});
```

Everything looks right, and it is not. Nothing stops `count` from being larger than the array. `sub_sum(arr, 9)` on those five numbers reads past the end. In JavaScript that returns `undefined`, and the function quietly gives back `NaN`. The test never asked.

Here is the same function in Yo with a contract:

```yo
pragma(Pragma.Verify);
{ ArrayList } :: import("std/collections/array-list");

sub_sum :: (
  fn(xs : &ArrayList(i32), count : usize, requires(count <= xs.len())) -> (r : i32)
)({
  mut(i) := usize(0);
  mut(sum) := i32(0);
  while(i < count, {
    invariant(i <= count);
    sum = (sum + xs(i));
    i = (i + usize(1));
  });
  sum
});
```

Three pieces are new. The first line turns verification on for the file. `requires(count <= xs.len())` is the precondition: what the caller has to promise. And `invariant(i <= count)` is a fact about the loop that holds on every trip around it. The return type `(r : i32)` gives the result a name, so that other clauses can talk about it.

What happens next is the interesting part. I ran three experiments with the compiler, on v0.2.88.

First I deleted the `requires`. The verifier found the bug by itself:

```text
fn@sub_sum.yo:4/index-in-bounds@11:18: REFUTED  counter-example: __yo_hv1_i = #x9010008670000000,
count = #x9010008670000001, xs = (List_bv32_mk ...)
```

The text is not friendly yet. It is a concrete way to break the function: a list of some length, `i` walked to that length, and a `count` one larger.

With the `requires` back in place, the function is proved:

```text
verify: 1 ok, 0 assumed, 0 outside-subset, 0 unproven, 0 infeasible, 0 contradictory, 0 refuted, ...
```

And a caller that breaks the promise is caught too, this time at the call:

```yo
one_too_many :: (fn(xs : &ArrayList(i32)) -> (r : i32))(sub_sum(xs, (xs.len() + usize(1))));
```

```text
fn@sub_sum.yo:17/requires#0: REFUTED  counter-example: xs = (List_bv32_mk ...)
```

The contract works from both ends. The function is only held responsible when the caller keeps its promise, and the caller has to show that it did.

Behind this is a program called [Z3](https://github.com/Z3Prover/z3), a solver. Yo turns the function into a question for each thing that could go wrong: an index past the end, a division by zero, a promise that might be false. For each one it writes down the facts that hold at that point in the function, adds the claim that the check fails, and asks Z3 whether all of that can be true at once. If Z3 says no, the check can never fail, and it is proved. If Z3 says yes, it hands back values that make it true, and those values break the function. That is the counter-example.

Yo's verifier follows [Dafny](https://dafny.org/)'s model, which is modular: a caller never reads the body of the function it calls, only the contract. Each function is proved once, on its own. The other half of a contract is `ensures`, what the function promises in return:

```yo
pragma(Pragma.Verify);

// The absolute value of a 32-bit integer.
abs_i32 :: (fn(x : i32, requires(x >= i32(-2147483647)), ensures(r >= i32(0))) -> (r : i32))(
  if(x < i32(0), -x, x)
);
```

Drop that precondition and run the verifier, and it answers with the most negative number a 32-bit integer can hold:

```text
fn@abs.yo:3/ensures#0: REFUTED  counter-example: x = #x80000000
```

Negate that number and it does not fit, which is exactly why the precondition is there. It is a bug a test suite can miss for years, and the solver found it at once.

There is more. `ensures` can compare a result with the value an argument had on entry, through `old(...)`. A refinement type is a type with a condition attached, such as `refine(i32, non_zero)`, a number that is not zero. And a longer proof can be split into `logic` functions and `lemma`s. That is material for a later post.

I have to be careful about what I claim here. Yo has a verifier. That does not mean a Yo program is proved. Today verification is opt-in, as you saw with the `pragma` line, and the verifier can only read a subset of the language. It is a small subset: about 2,000 functions in the standard library are outside it today. Nor does it guess. Delete the `invariant` line from `sub_sum` and it says so:

```text
cannot verify: while loop without a leading invariant(...)
```

I would rather have that than a confident wrong answer.

You also do not have to run the verifier to get something from a contract. In the default mode, every contract is checked while the program runs. The bad call above stops the program with `requires failed: count <= (xs.len)()` and the file and line. Nothing slips through silently.

I am thinking about making a written spec mandatory for every function. A model would have to write one, and the verifier would check the body against it. I decided on December 9 that this is where Yo goes. The default should flip in v0.2.94, the last release before v0.3.0. It is not implemented yet, and I still have to measure what it does to compile time.

A rule like that is easy to game. A model can satisfy "every function needs an `ensures`" by writing `ensures(true)`. So the verifier grades specs. An `ensures` that is true for any body at all is `trivial`. One that copies the body's expression is `restated`. A function with no spec is `unspecified`. The first and the last will be errors. A restated clause is only counted.

Writing proofs will be optional. What I ask of the author, model or human, is the contract: the `requires` and the `ensures`. The proving is the solver's work. Where the solver cannot read a function, its contract is checked at run time instead, as you saw above.

This feature is still in development, and I will write more about it in the future.

## Saying Goodbye to Algebraic Effects

An effect handler is a way for code deep inside a pile of calls to stop and ask a question of whoever is further up. "I need to write to a log. Where should it go?" The answer can come from many levels up, without being passed down through every function in between, and when it arrives the code carries on from where it stopped. Think of an exception that can be caught, answered, and then resumed.

I have wanted algebraic effects in Yo for years. In my last post I said they could be approached through dependency injection and implicit parameters, the way [Scala](https://www.scala-lang.org/) does it. By May the parameters had become explicit and there was a handler form, `ctl`, with `unwind` to escape. I also claimed Yo had one-shot delimited continuations, a way for a program to pause in the middle of a calculation and resume the rest of it later, just once. An audit in November showed that was generous. No continuation was ever captured. What Yo really had was a thread-local flag, a value buffer, and a test after every call that might escape. In other words, an exception mechanism. Every one of the 96 handlers in the compiler was for exceptions, and nothing anywhere resumed.

I hesitated. On November 28 I wrote that I leaned toward keeping algebraic effects, because they made Yo different from Rust. After reading the audit I changed my mind the same day. Three things decided it, the three concerns I had written down that day: the mechanism "introduces too much complexity, might be hard for verification, and having two ways of handling error/exception make our std inconsistent".

The complexity was measurable. About 7,100 lines of the compiler, 2.2% of it, existed only to support handlers. A hello-world program compiled to 26 flag tests. About 60 fixed bugs named the mechanism, and two days of probing found ten more.

The verification problem is the one that settled it. A contract describes the value a caller receives. `unwind` hands a value to a different function than the one that was called, so no contract sees it. In one experiment, a verified caller proved an index safe from the contract of a function it called. That function's handler then unwound a value that broke the index, and the proved check failed at run time. A false proof is worse than no proof. With a `Result`, the failure is a value, and the contract already describes it.

And the standard library had two ways to fail. 236 signatures failed through a handler and about 195 through a `Result`. Fourteen functions were exported twice, once for each style: `parse` and `parse_exn`, `decode` and `decode_exn`.

So `ctl` and `unwind` were deleted in v0.2.86. A failure is now a value, `Result(T, E)`, and `try` hands it back to your caller:

```yo
MathError :: enum(DivideByZero);

divide :: (fn(n : i32, d : i32) -> Result(i32, MathError))(
  if(d == i32(0), .Err(.DivideByZero), .Ok(n / d))
);

// `try` gives back the number, or returns the error to our own caller.
double :: (fn(d : i32) -> Result(i32, MathError))(.Ok(try(divide(i32(10), d)) * i32(2)));
```

A function now leaves only through its own `return`, so its contract covers every value a caller can receive.

That was the end of algebraic effects in Yo. It was not the end of handlers. The audit had shown where the cost of the old mechanism was: all of it came from the exit. The other half, a signature that says what a function is allowed to do, never depended on `unwind` and stayed. And I still wanted handlers. So a few days before `ctl` was deleted, on December 5, I chose a new direction for them, in the capability-passing style of [Effekt](https://effekt-lang.org/). The plan calls them lexical handlers.

The idea is to take the handler out of the call stack and make it an ordinary argument. A function that needs a logger does not search up the stack for whoever installed one. It takes the logger as a parameter and calls a method on it. In Yo, an effect interface is a trait (a named list of methods), a handler is any value that implements it, and an operation is a method call that returns to its place:

```yo
Emit :: trait(
  emit : (fn(self : &mut Self, v : i32) -> unit)
);
Sum :: struct(total : i32);
impl(
  Sum,
  Emit(
    emit : (fn(self : &mut Self, v : i32) -> unit)({
      self.total = (self.total + v);
    })
  )
);

// `twice` does not know what `out` is, only that it can `emit`.
twice :: (fn(generic(H : Type), out : &mut H, where(H <: Emit)) -> unit)({
  out.emit(i32(1));
  out.emit(i32(2));
});
```

Hand `twice` a handler that keeps only the last value instead of one that adds, and `twice` does not change. That is what "lexical" means here: which handler an operation reaches is decided by the text, and you can see it in the signature. Nobody searches.

The condition I set was that this must not weaken formal verification, and it does not. A lexical handler has no way to end its caller, so the false proof cannot happen. A call through a handler is proved from the interface's contract, and each handler is proved against that contract once. For input and output, `io : Io` is a lexical handler already. I will come back to that.

What I gave up is the part that made algebraic effects famous. A lexical handler cannot pause a function written in the ordinary way and resume it later. If a computation must be suspended and continued, it is written as a coroutine. Its requests are `yield`s, and the handler is whoever holds the coroutine and calls `resume`. So the plan has two tiers. A handler that answers a question works today, and v0.2.88 is the first release in which a function that uses one can be proved against the interface's contract. A handler that resumes is built on coroutines, which are still on the way. Generators are the familiar case of a resumable computation, and they need no handler machinery of their own:

```yo
// A generator: it pauses at each `yield` and resumes on the next request.
count_up :: (fn(limit : i32) -> Impl(Iterator(Item := i32)))(
  gen({ limit }() => {
    mut(i) := i32(0);
    while(i < limit, {
      yield(i);
      i = (i + i32(1));
    });
  })
);
```

`gen` arrived in v0.2.87. Coroutines, which are generators that also take a value back at each resume, are next. One more piece of the plan is waiting on a test with the models: a short way to write a one-off handler, which lands in v0.2.89 if they write it more easily than the `Sum` type above.

What is not coming back is the old kind of handler: one found by searching up the stack, which can take over the function that called it.

## What Else Changed

A few more changes deserve a paragraph each.

### The compiler is written in Yo

In March it was TypeScript. Today it is 269 files and about 347,000 lines of Yo, and it compiles itself. The self-hosted compiler got over the line on August 3, and the TypeScript source was retired on August 20. To build Yo now, you start from the last released compiler and let it build the new one. So the language has to be good enough to write a compiler in, every day, which is the best test I know.

### A function uses only what it is handed

Nothing reads a hidden global event loop or a hidden memory allocator. If a function does input or output, it takes `io : Io` as a parameter, and you pass it on. The signature is the list of what a function may do, and `yo effects` prints it.

### Unsafe code is marked

Raw memory pointers, calls into C and inline assembly need a note at the top of the file. In the rest of the language, integer overflow, division by zero and an index past the end stop the program and name the file and line, instead of corrupting memory:

```text
integer addition overflow (at ovf.yo:3:10)
```

### The tools are built for agents

No model has Yo in its training data, so `yo context` prints the whole language as one guide, matched to the installed compiler. Almost every error has a code, `yo explain E0911` prints a longer explanation, and `yo fix` applies a repair when exactly one edit fixes the problem. It matters more than I expected. In that December test, the models that had read the guide passed 95% to 100% of the exercises on the first attempt. The ones that had not passed 0% to 39%.

### One way to write each thing

There is no function overloading and no variable shadowing. There is no `+=` either:

```text
error[E0010]: Yo has no compound assignment: `+=` is an operator followed by `=`. Write the assignment out: `r = (r + i32(1))`.
```

### No backward compatibility

There are no users to break yet, so a change lands in one piece with every caller rewritten: no deprecation window, no alias, no shim. It is the only reason the changes in this post could happen in nine months.

## The Common Thread

The Yo language has changed a lot since my last blog post, and the changes are mainly driven by the need to make it LLM-friendly, explicit and clear. Looking back, each one did one of two things. It removed a way for code to mean something other than what it says: the two calling syntaxes, the sharing hidden inside `ref(...)`, the macros, the line break that decided how a sum was grouped. Or it made the tools more honest about what they had checked: the origin written in a type, the contract checked from both ends, the verifier that says "I cannot read this loop" instead of guessing.

The result looks more like Rust than I planned. It has Rust's ownership, its `Rc` and `Arc`, its `Result` and its borrow checker. I have made peace with that. Rust got a lot of this right, and models write it all day, which counts for something too. What Yo keeps of its own is a borrow checker without lifetime annotations, capabilities and handlers as plain values, compile-time evaluation, and a verifier in the compiler.

I said at the start that I no longer write code, and that a model writes while a model reviews. That leaves me with the decisions, and I now keep them where a machine can check them. Every binding decision in the project is a row in one registry, 172 of them today, and each row names the test or the error code that enforces it. A row without one has to say why, and their number is not allowed to grow. When a model proposes a change, it has to look up which rows it touches first.

That is what "auditable by people" means to me. Not that I read every line. That I could, and that the one thing only I can give, what the program is meant to do, is written down where everyone can see it.

By Yiyi,  
For Yo: https://github.com/shd101wyy/Yo  
December 2026
