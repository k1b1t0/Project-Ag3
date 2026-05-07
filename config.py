import os
from dotenv import load_dotenv

# Load environment variables from .env file
load_dotenv()

# Paths
# BASE_DIR is now the current directory where config.py lives
BASE_DIR = os.path.dirname(os.path.abspath(__file__))

# We use eval_logs and eval_results to avoid conflict with root-owned directories legacy
LOGS_DIR = os.path.join(BASE_DIR, "eval_logs")
RUNS_LOG_DIR = os.path.join(LOGS_DIR, "runs")
EVAL_LOG_DIR = os.path.join(LOGS_DIR, "evaluations")
RESULTS_DIR = os.path.join(BASE_DIR, "eval_results")

# Ensure directories exist
os.makedirs(RUNS_LOG_DIR, exist_ok=True)
os.makedirs(EVAL_LOG_DIR, exist_ok=True)
os.makedirs(RESULTS_DIR, exist_ok=True)

# Agent Settings
# Read MODEL_NAME from .env, default to gemini-2.5-pro if not set
MODEL_NAME = os.environ.get("GEMINI_MODEL", "gemini-2.5-pro")
RUNS_PER_TASK = 2
NUM_TASKS = 1

# System Settings
TASK_FILE = os.path.join(BASE_DIR, "data", "sample_tasks.json")
SKILL_FILE = os.path.join(BASE_DIR, ".agent", "skills", "python-code-generation", "SKILL.md")
SKILL_PATH = os.path.basename(os.path.dirname(SKILL_FILE))
