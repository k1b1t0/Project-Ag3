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
    ds = load_dataset("SWE-bench/SWE-bench", split="test", streaming=True)
    
    tasks = []
    # Fetch NUM_TASKS tasks
    for idx, row in enumerate(ds):
        if idx >= NUM_TASKS:
            break
            
        try:
            fail_to_pass = json.loads(row.get("FAIL_TO_PASS", "[]"))
        except:
            fail_to_pass = []
            
        try:
            pass_to_pass = json.loads(row.get("PASS_TO_PASS", "[]"))
        except:
            pass_to_pass = []
            
        tasks.append(Task(
            task_id=row["instance_id"],
            question_id=row["instance_id"],
            repo=row["repo"],
            base_commit=row["base_commit"],
            version=row.get("version", "3.9"),
            environment_setup_commit=row.get("environment_setup_commit", ""),
            test_patch=row.get("test_patch", ""),
            problem=row.get("problem_statement", ""),
            difficulty="unknown",
            fail_to_pass=fail_to_pass,
            pass_to_pass=pass_to_pass
        ))
        
    with open(CACHE_FILE, "w") as f:
        json.dump([t.model_dump() for t in tasks], f, indent=2)
        
    return tasks
