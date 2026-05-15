# SWE-bench Dataset Schema

## Description
A benchmark for evaluating LMs on resolving real-world GitHub issues. Each instance represents a software engineering task requiring codebase editing and execution-based validation.

## Schema Attributes

### Identifiers
- `instance_id` (string): Unique task ID (format: `repo__issue_number`).
- `repo` (string): Source GitHub repository name.

### Context
- `problem_statement` (string): The issue/bug report description.
- `base_commit` (string): The repository state (commit hash) before the fix.
- `version` (string): Repo version for environment setup.
- `hints_text` (string): Optional PR comments providing context.

### Solution & Testing
- `patch` (string): The "Gold Patch" (reference solution).
- `test_patch` (string): Testing code used to verify the fix.
- `FAIL_TO_PASS` (list): Test cases that fail before the fix and pass after.
- `PASS_TO_PASS` (list): Existing tests that must remain passing (prevention of regression).

### Execution
- `environment_setup_commit` (string): Commit hash for installing required dependencies.

## Agent Instructions
1. Checkout the repository at `base_commit`.
2. Install the environment using `version` and `environment_setup_commit`.
3. Analyze `problem_statement` to identify and fix the bug.
4. Generate a `.patch` file as output.
5. Verification: The fix is successful if all tests in `FAIL_TO_PASS` and `PASS_TO_PASS` result in a `pass` state.