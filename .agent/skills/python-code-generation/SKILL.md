name: python-code-generation
description: Generates a Python patch to resolve an issue.
goal: "Generate a standard Unified Diff patch to fix the described problem."

input:
  problem_statement: string (The issue description)

output:
  patch: string (A unified diff patch)

instructions:
  1. Analyze the problem statement.
  2. Provide a single Unified Diff patch that fixes the issue. 
  3. Ensure the patch is formatted correctly so it can be applied with `patch -p1`.
