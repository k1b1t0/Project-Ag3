import os
import time
import json

try:
    from google import genai
except ImportError:
    genai = None

from config import RUNS_LOG_DIR, MODEL_NAME, SKILL_FILE, LOGS_DIR
from agent.wrapper import reset_log, get_log
from agent.tools import tools
from tqdm import tqdm
from schemas.models import Task, TestResult, RunLog, RunSummary

CODES_DIR = os.path.join(LOGS_DIR, "codes")
os.makedirs(CODES_DIR, exist_ok=True)

# Read API key
API_KEY = os.environ.get("GEMINI_API_KEY", "")

def run_agent_for_task(task: Task, run_id: int):
    """
    Orchestrates the LLM and the tools for a single run of a task.
    """
    reset_log()
    task_id = task.task_id
    start_time = time.time()
    
    # 1. Ask LLM for a plan and code
    skill_instructions = ""
    if os.path.exists(SKILL_FILE):
        with open(SKILL_FILE, "r") as f:
            skill_instructions = f.read()

    prompt = f"Problem:\n{task.problem}\n\n"
    if skill_instructions:
        prompt += f"System Instructions:\n{skill_instructions}\n\n"
    prompt += "Please provide the Python code following the instructions above."

    init_plan = "Plan: 1. Write file. 2. Run file." # Mock plan
    final_code = ""
    error_type = None
    
    try:
        # Check if the user has provided a Gemini API Key via .env and the package is installed
        if API_KEY and genai:
            client = genai.Client(api_key=API_KEY)
            tqdm.write(f"  -> Agent is generating code (Model: {MODEL_NAME})... (Please wait 40-60s for API response)")
            response = client.models.generate_content(
                model=MODEL_NAME,
                contents=prompt
            )
            tqdm.write("  -> Code generated! Starting tests...")
            # Cleanup markdown wrapper
            final_code = response.text.replace('```python', '').replace('```', '').strip()
            
            # Save the generated code
            code_file = os.path.join(CODES_DIR, f"{task_id}_{run_id}.py")
            with open(code_file, "w") as f:
                f.write(final_code)
            tqdm.write(f"  -> Code saved to {code_file}")
        else:
            # Fallback to a mock code snippet if no API is available
            final_code = "def add(a, b):\n    return a + b"
            
        # 2. Simulate execution (Agent executing its plan)
        # We skip mock run_python here because generated code expects stdin
        temp_file = "temp_solution.py"
        tools["write_file"](temp_file, final_code)
        
        # Cleanup
        if os.path.exists(temp_file):
            os.remove(temp_file)
            
    except Exception as e:
        error_type = "runtime_error"
        print(f"Error in agent run: {e}")

    # 3. Execution - Test via Docker
    test_results = []
    final_status = "done"
    
    import tempfile
    import subprocess
    
    # Try to extract diff if wrapped in markdown
    patch_text = final_code
    if "```diff" in patch_text:
        patch_text = patch_text.split("```diff")[1].split("```")[0].strip()
    elif "```patch" in patch_text:
        patch_text = patch_text.split("```patch")[1].split("```")[0].strip()
    elif "```" in patch_text:
        patch_text = patch_text.split("```")[1].split("```")[0].strip()
        if patch_text.startswith("python"):
            patch_text = patch_text[6:].strip()

    with tempfile.TemporaryDirectory() as tmpdir:
        test_patch_path = os.path.join(tmpdir, "test.patch")
        agent_patch_path = os.path.join(tmpdir, "agent.patch")
        with open(test_patch_path, "w") as f:
            f.write(task.test_patch)
        with open(agent_patch_path, "w") as f:
            f.write(patch_text)
            
        # Very basic test setup, actual SWE-bench uses complex env setup
        test_files_str = " ".join(task.fail_to_pass)
        dockerfile_content = f"""
FROM python:{task.version}
RUN apt-get update && apt-get install -y git && rm -rf /var/lib/apt/lists/*
RUN git clone https://github.com/{task.repo} /app
WORKDIR /app
RUN git checkout {task.base_commit}
COPY test.patch /app/test.patch
RUN git apply /app/test.patch || echo "Test patch applied with errors"
COPY agent.patch /app/agent.patch
RUN git apply /app/agent.patch || echo "Agent patch applied with errors"
RUN pip install pytest || true
RUN pip install -e . || pip install . || true
CMD ["pytest", "-v", {', '.join(['"' + t + '"' for t in task.fail_to_pass])}]
"""
        with open(os.path.join(tmpdir, "Dockerfile"), "w") as f:
            f.write(dockerfile_content)
            
        tqdm.write("  -> Building and running Docker evaluation...")
        image_name = f"swe_eval_{task_id.lower().replace('__', '_')}"
        
        try:
            # Build
            subprocess.run(["docker", "build", "-t", image_name, tmpdir], check=True, capture_output=True, text=True)
            # Run
            run_proc = subprocess.run(["docker", "run", "--rm", image_name], capture_output=True, text=True, timeout=120)
            
            output = run_proc.stdout + "\n" + run_proc.stderr
            passed = (run_proc.returncode == 0)
            
            test_results.append(TestResult(
                stdin="pytest " + test_files_str,
                expected="pass",
                actual=output[:1000],
                error=None if passed else output[:1000],
                passed=passed
            ))
            if not passed:
                error_type = "wrong_answer"
                
        except subprocess.TimeoutExpired:
            test_results.append(TestResult(
                stdin="pytest", expected="pass", actual="timeout", error="timeout", passed=False
            ))
            error_type = "runtime_error"
        except subprocess.CalledProcessError as e:
            test_results.append(TestResult(
                stdin="docker build", expected="pass", actual=str(e), error=e.stderr[:1000] if e.stderr else str(e), passed=False
            ))
            error_type = "runtime_error"
        except Exception as e:
            test_results.append(TestResult(
                stdin="docker run", expected="pass", actual=str(e), error=str(e), passed=False
            ))
            error_type = "runtime_error"
            
        subprocess.run(["docker", "rmi", image_name], capture_output=True)
                
    latency_ms = int((time.time() - start_time) * 1000)
    tests_passed = sum(1 for t in test_results if t.passed)
    
    run_summary = RunSummary(
        tests_total=len(test_results),
        tests_passed=tests_passed,
        tool_calls=len(get_log()),
        tool_calls_success=sum(1 for log in get_log() if log["status"] == "success")
    )
    
    log_data = RunLog(
        task_id=task_id,
        run_id=run_id,
        question_id=task.question_id,
        timestamp=time.time(),
        init_plan=init_plan,
        tool_calls=get_log(),
        final_code=final_code,
        test_results=test_results,
        final_status=final_status,
        error_type=error_type,
        latency_ms=latency_ms,
        summary=run_summary
    )
    
    # Save log
    filename = os.path.join(RUNS_LOG_DIR, f"{task_id}_{run_id}.json")
    with open(filename, "w") as f:
        f.write(log_data.model_dump_json(indent=2))
        
    return filename
