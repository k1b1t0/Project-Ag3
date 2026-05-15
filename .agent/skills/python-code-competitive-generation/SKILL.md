---
name: python-code-competitive-generation
description: A skill specified for code generation in Python
---

# Skill: Python Competitive Programming

## Goal
Given an algorithmic problem statement, produce a correct Python solution
that passes all provided test cases on the first attempt.

## Constraints
- Language: Python 3.10+
- I/O: read from stdin via `input()`, print to stdout via `print()`
- Libraries: builtins only — `collections`, `itertools`, `math`, `heapq`, `sys`
- No external packages, no file I/O, no network calls
- Solution must terminate within the time limit (assume ≤ 2s)

## Reasoning strategy
Before writing any code, reason through the following steps explicitly:

1. **Parse the problem** — identify input format, output format, edge cases
2. **Identify constraints** — what is n? Is O(n²) acceptable or do I need O(n log n)?
3. **Choose algorithm** — sorting / DP / greedy / graph / math / brute force
4. **Trace an example** — mentally run through the sample input
5. **Write the solution** — complete, runnable, handles all edge cases

## Code requirements
- Single file, reads from stdin, prints to stdout
- Handle multiple test cases if the problem specifies (read T, loop T times)
- No debug prints in final output
- Use `sys.stdin` for faster input when n > 10^4

## Output format
Return ONLY the Python code. No explanation, no markdown fences, no comments
unless they clarify non-obvious logic.

## Success criteria
- All provided test cases pass
- No runtime errors (IndexError, ZeroDivisionError, RecursionError, etc.)
- No TLE — solution complexity matches problem constraints