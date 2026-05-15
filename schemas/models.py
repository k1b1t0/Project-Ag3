from pydantic import BaseModel
from typing import List, Optional, Any, Dict

class TestCase(BaseModel):
    stdin: str
    expected: str

class Task(BaseModel):
    task_id: str
    question_id: str
    repo: str
    base_commit: str
    version: str
    environment_setup_commit: str
    test_patch: str
    problem: str
    difficulty: str
    fail_to_pass: List[str]
    pass_to_pass: List[str]

class TestResult(BaseModel):
    stdin: str
    expected: str
    actual: str
    error: Optional[str] = None
    passed: bool

class RunSummary(BaseModel):
    tests_total: int
    tests_passed: int
    tool_calls: int
    tool_calls_success: int

class RunLog(BaseModel):
    task_id: str
    run_id: int
    question_id: str
    timestamp: float
    init_plan: str
    tool_calls: List[Dict[str, Any]]
    final_code: str
    test_results: List[TestResult]
    final_status: str
    error_type: Optional[str] = None
    latency_ms: int
    summary: RunSummary

class SpecEval(BaseModel):
    observable: str
    goal_clarity_score: float
    constraint_coverage: float
    judge_notes: str
    score: float

class DesignEval(BaseModel):
    observable: str
    plans: Optional[List[Dict[str, Any]]] = None
    score: float

class ConnEval(BaseModel):
    total_tool_calls: int
    successful_calls: int
    failed_calls: int
    tool_call_success_rate: float
    tools_used: Dict[str, int]
    score: float

class ExecEval(BaseModel):
    run_results: List[bool]
    run_pattern: str
    accuracy: float
    consistency_mode_count: int
    consistency: float
    pass_at_1: float
    pass_at_3: float
    pass_at_5: float
    latency_ms_avg: float
    score: float

class FinalEval(BaseModel):
    task_id: str
    question_id: str
    failed_runs: int
    overall_score: float
    attributed_failures: List[Dict[str, Any]]
    attribution_summary: Dict[str, int]

class EvaluationResult(BaseModel):
    specification: SpecEval
    design: DesignEval
    connecting: ConnEval
    execution: ExecEval
    evaluation: FinalEval

class SummaryAggregate(BaseModel):
    overall_score_mean: float
    specification_score_mean: float
    design_score_mean: float
    connecting_score_mean: float
    execution_score_mean: float
    accuracy_mean: float
    consistency_mean: float
    pass_at_1_mean: float
    pass_at_3_mean: float
    pass_at_5_mean: float

class SummaryFailureAttribution(BaseModel):
    total_failed_runs: int
    specification: int
    design: int
    connecting: int
    execution: int

class SummaryReport(BaseModel):
    run_date: str
    skill_path: str
    n_tasks: int
    n_runs_each: int
    model: str
    aggregate: SummaryAggregate
    failure_attribution: SummaryFailureAttribution
    evaluations: List[EvaluationResult]
