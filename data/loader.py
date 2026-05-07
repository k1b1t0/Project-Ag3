import json
import os
from datasets import load_dataset
from config import NUM_TASKS
from schemas.models import Task, TestCase

CACHE_FILE = "data/fetched_tasks.json"

def load_tasks():
    """
    Loads tasks from LiveCodeBench via HuggingFace datasets.
    We format them to match the agent runner expectations.
    """
    if os.path.exists(CACHE_FILE):
        print(f"Loading tasks from cache: {CACHE_FILE}")
        with open(CACHE_FILE, "r") as f:
            data = json.load(f)
            return [Task.model_validate(t) for t in data]
            
    print("Fetching dataset from HuggingFace...")
    ds = load_dataset("livecodebench/code_generation", split="test", streaming=True)
    
    tasks = []
    # Fetch NUM_TASKS tasks (skip first item)
    for idx, row in enumerate(ds):
        if idx >= NUM_TASKS:
            break
            
        tests = []
        try:
            tests.extend(json.loads(row.get("public_test_cases", "[]")))
        except Exception as e:
            print(f"Error parsing public test cases: {e}")
            
        try:
            tests.extend(json.loads(row.get("private_test_cases", "[]")))
        except Exception as e:
            print(f"Error parsing private test cases: {e}")
            
        test_cases = []
        for t in tests:
            test_cases.append(TestCase(
                stdin=t.get("input", ""),
                expected=t.get("output", "").strip()
            ))
            
        tasks.append(Task(
            task_id=f"lcb_{idx}",
            question_id=row["question_id"],
            problem=row["question_content"],
            difficulty=row.get("difficulty", "unknown"),
            test_cases=test_cases
        ))
        
    with open(CACHE_FILE, "w") as f:
        json.dump([t.model_dump() for t in tasks], f, indent=2)
        
    return tasks
