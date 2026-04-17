# HumanEval AI Agent Test Runner

A robust Python framework to evaluate AI Code Generation agents (like Gemini) against the OpenAI HumanEval dataset. It uses a self-hosted Docker container with the Piston API to securely run generated Python code, while LangSmith monitors and logs prompt traces, LLM outputs, and sandbox results.

## Prerequisites

- [Docker](https://docs.docker.com/get-docker/) installed.
- **Gemini API Key**: Yes, you need to obtain an API Key from Google AI Studio. You can get one here: [Google AI Studio](https://aistudio.google.com/app/apikey).
- **LangSmith Tracing (Optional but highly recommended)**: Sign up at [LangSmith](https://smith.langchain.com/) to get an API key for observability.

## Project Structure

```text
/
├── .env.example             # Template for API keys and configurations
├── setup_piston.sh          # Script to initialize Piston Docker setup
├── requirements.txt         # Python dependencies
├── runner.py                # Main test runner script
└── .agent/skills/code-generation-mock/
    └── Skill.md             # The System Prompt guiding the AI agent
```

## Setup Instructions

**1. Cấu hình biến môi trường**
Copy file `.env.example` thành `.env` và nhập API Keys của bạn vào:
```bash
cp .env.example .env
```
_(Hãy chắc chắn là bạn đã set `GEMINI_API_KEY`)_

**2. Khơi chạy hệ thống**
Hệ thống sử dụng Docker Compose bao gồm 2 services:
1. `piston` (chứa execution engine - tự quản lý ngôn ngữ qua disk volume).
2. `runner` (chạy script Python cô lập không rác máy).

Để chạy Evaluation, sử dụng câu lệnh:

```bash
docker compose run runner --limit 10 --runs 5
```

- `--limit`: Số lượng task test (Mặc định: 10).
- `--runs`: Số lần làm đối với mỗi test case.

**Output:**
The script will log progress in the terminal and write structured results to `results.jsonl`. Each record includes:
- `task_id` (e.g. `HumanEval/0`)
- `run_idx` (0-4 if runs=5)
- `passed` (True/False)
- `error_type` (e.g., RuntimeError, NetworkError)
- `exit_code`

You can later aggregate `results.jsonl` to calculate exact Pass@k metrics.

## Observability

All API calls to Gemini and the execution steps inside Piston are decorated with `@traceable`. 
If `LANGCHAIN_TRACING_V2=true` in your `.env` file, all requests will be transparently logged to your LangSmith project (`humaneval-eval`). You'll be able to inspect exact prompts sent to the LLM, raw code extracted, and container execution outcomes.
