import os
import re
import json
import argparse
import time
import requests
from dotenv import load_dotenv
from google import genai
from datasets import load_dataset
from langsmith import traceable

# Load environment variables
load_dotenv()

# Configure Gemini via google.genai
api_key = os.getenv("GEMINI_API_KEY")
if not api_key or api_key == "your_gemini_api_key_here":
    print("Warning: GEMINI_API_KEY is missing or invalid. Please check your .env file.")
client = genai.Client(api_key=api_key)

# We load the model from .env so you can change it without editing code
model_id = os.getenv("GEMINI_MODEL", "gemini-1.5-flash")

class PistonExecutor:
    def __init__(self, base_url="http://localhost:2000"):
        self.base_url = base_url

    def install_package(self, language="python", version="3.11.0"):
        url = f"{self.base_url}/api/v2/packages"
        payload = {"language": language, "version": version}
        
        for _ in range(5):
            try:
                print(f"Ensuring {language} {version} is installed in Piston...")
                response = requests.post(url, json=payload, timeout=60)
                if response.status_code == 500 and "Already installed" in response.text:
                    print(f"Package {language} {version} is already installed.")
                    return
                response.raise_for_status()
                print(f"Package {language} {version} is ready.")
                return
            except Exception as e:
                print(f"Waiting for Piston API to be available... ({e})")
                time.sleep(3)
        
        print(f"Warning: Failed to install/verify {language} via Piston API: Connection error.")

    @traceable(name="execute_piston")
    def execute(self, code: str) -> dict:
        url = f"{self.base_url}/api/v2/execute"
        payload = {
            "language": "python",
            "version": "3.11.0",
            "files": [{"content": code}],
            "run_timeout": 3000
        }
        try:
            response = requests.post(url, json=payload, timeout=15)
            if response.status_code != 200:
                with open("logs/debug_piston.log", "a", encoding="utf-8") as f:
                    f.write(f"--- PISTON API ERROR {response.status_code} ---\n{response.text}\n")
                    f.write("-" * 60 + "\n\n")
                return {
                    "passed": False, 
                    "error_type": "PistonAPIError", 
                    "stderr": response.text
                }
                
            data = response.json()
            if "run" in data:
                run_data = data["run"]
                exit_code = run_data.get("code")
                signal = run_data.get("signal")
                stdout = run_data.get("stdout", "")
                stderr = run_data.get("stderr", "")
                
                error_type = None
                if signal == "SIGKILL":
                    error_type = "TO" # Timeout
                elif signal is not None:
                    error_type = "SG" # Signal death
                elif exit_code != 0:
                    error_type = "RE" # Runtime error
                    
                return {
                    "passed": error_type is None,
                    "exit_code": exit_code,
                    "stdout": stdout,
                    "stderr": stderr,
                    "error_type": error_type
                }
            else:
                return {
                    "passed": False, 
                    "error_type": "XX", 
                    "stderr": str(data)
                }
        except requests.exceptions.Timeout:
            return {"passed": False, "error_type": "TO", "stderr": "Client Request Timeout"}
        except requests.exceptions.RequestException as e:
            return {"passed": False, "error_type": "NetworkConnectionError", "stderr": str(e)}


@traceable(name="generate_code", run_type="llm")
def generate_code(prompt: str) -> str:
    max_retries = 5
    base_delay = 15 # seconds
    
    for attempt in range(max_retries):
        try:
            response = client.models.generate_content(
                model=model_id,
                contents=prompt,
                config={"temperature": 0.8}
            )
            return response.text
        except Exception as e:
            error_str = str(e)
            if "429" in error_str or "RESOURCE_EXHAUSTED" in error_str or "503" in error_str or "UNAVAILABLE" in error_str:
                wait_time = base_delay * (2 ** attempt)
                print(f"\n[API Limits] Hit rate limit or high demand (429/503). Waiting {wait_time}s to retry (Attempt {attempt+1}/{max_retries})...")
                time.sleep(wait_time)
            else:
                print(f"Error during generation: {e}")
                return f"Error: {e}"
                
    return "Error: Maximum retries exceeded for API limits."

@traceable(name="extract_code")
def extract_code(llm_output: str) -> str:
    match = re.search(r"```python\s*(.*?)\s*```", llm_output, re.DOTALL)
    if match:
        return match.group(1).strip()
    return llm_output.strip()

def run_evaluation(start=0, end=5, runs=5, tasks_per_minute=10):
    os.makedirs("logs", exist_ok=True)
    os.makedirs("results", exist_ok=True)
    open("logs/debug_gemini.log", "w", encoding="utf-8").close()
    open("logs/debug_piston.log", "w", encoding="utf-8").close()

    # Load System Prompt
    skill_path = ".agent/skills/code-generation-mock/Skill.md"
    try:
        with open(skill_path, "r", encoding="utf-8") as f:
            skill_prompt = f.read()
    except FileNotFoundError:
        print(f"Warning: {skill_path} not found. Using default skill prompt.")
        skill_prompt = "You are an expert Python developer tasked with writing clean, robust Python code."

    print("Loading HumanEval dataset...")
    # HumanEval split is typically "test" in huggingface
    dataset = load_dataset("openai_humaneval", split="test")

    executor = PistonExecutor(os.getenv("PISTON_API_URL", "http://piston:2000"))
    executor.install_package("python", "3.11.0")

    tasks = list(dataset)[start:end]
    print(f"Starting evaluation on {len(tasks)} tasks, {runs} runs per task.")

    results_file = "results/results.jsonl"
    total_runs = len(tasks) * runs
    current_run = 0
    completed_tasks = 0

    with open(results_file, "w", encoding="utf-8") as f:
        for task in tasks:
            task_id = task["task_id"]
            task_prompt = task["prompt"]
            test_code = task["test"]
            entry_point = task["entry_point"]

            full_prompt = f"{skill_prompt}\n\nTask:\nPlease complete the following code:\n```python\n{task_prompt}\n```"

            for run_idx in range(runs):
                current_run += 1
                try:
                    print(f"[{current_run}/{total_runs}] Evaluating {task_id} (run {run_idx+1}/{runs})... ", end="", flush=True)
                    
                    # 1. Generate code from Gemini
                    raw_output = generate_code(full_prompt)
                    
                    with open("logs/debug_gemini.log", "a", encoding="utf-8") as dlog:
                        dlog.write(f"=== Task: {task_id} | Run: {run_idx+1}/{runs} ===\n{raw_output}\n")
                        dlog.write("-" * 60 + "\n\n")
                    
                    # 2. Extract Python block
                    extracted_code = extract_code(raw_output)
                    
                    # 3. Assemble full code to run
                    assembled_code = f"{extracted_code}\n\n{test_code}\n\ncheck({entry_point})\n"
                    
                    # 4. Execute in Sandbox
                    exec_result = executor.execute(assembled_code)
                    
                    with open("logs/debug_piston.log", "a", encoding="utf-8") as plog:
                        plog.write(f"=== Task: {task_id} | Run: {run_idx+1}/{runs} ===\n")
                        plog.write("--- INPUT CODE ---\n")
                        plog.write(assembled_code.strip() + "\n\n")
                        plog.write("--- OUTPUT JSON ---\n")
                        plog.write(json.dumps(exec_result, indent=2) + "\n")
                        plog.write("-" * 60 + "\n\n")
                    
                    # 5. Record result
                    passed = exec_result.get("passed", False)
                    error_type = exec_result.get("error_type")
                    
                    print(f"{'PASSED' if passed else 'FAILED'}")
                    if not passed and error_type:
                        print(f"         Reason: {error_type}")
                    
                    record = {
                        "task_id": task_id,
                        "run_idx": run_idx,
                        "passed": passed,
                        "error_type": error_type,
                        "exit_code": exec_result.get("exit_code")
                    }
                    
                    f.write(json.dumps(record) + "\n")
                    f.flush()
                except Exception as e:
                    print(f"\nError processing {task_id} run {run_idx}: {str(e)}")
                    record = {
                        "task_id": task_id,
                        "run_idx": run_idx,
                        "passed": False,
                        "error_type": "EvaluationScriptError",
                        "error_msg": str(e)
                    }
                    f.write(json.dumps(record) + "\n")
                    f.flush()
            
            completed_tasks += 1
            if completed_tasks % tasks_per_minute == 0 and task != tasks[-1]:
                print(f"\n[Safe Mode] Reached {tasks_per_minute} tasks. Pausing 60s to reset rate limit...")
                time.sleep(60)

    print(f"\nEvaluation finished. Results saved to {results_file}")
    # Return the metrics file logic
    return results_file
