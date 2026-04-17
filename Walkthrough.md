# Project Walkthrough & Data Flow

Dự án Test Runner tự động đánh giá LLM trên tập HumanEval bằng Piston API. Mọi thao tác biên dịch mã nguồn độc hại từ AI sẽ được chạy trong môi trường Sandbox cô lập (Piston).

## 1. Data Flow Architecture

```mermaid
sequenceDiagram
    participant User
    participant Runner as Python Runner
    participant Dataset as HuggingFace
    participant LLM as Gemini 3.1
    participant Sandbox as Piston API
    participant Disk as results.jsonl

    User->>Runner: Start (`docker compose run runner`)
    Runner->>Dataset: Fetch `openai_humaneval`
    Runner->>Sandbox: Kiểm tra & cài đặt Python 3.11
    
    loop For each task (limit=10, runs=5)
        Runner->>Runner: Load `Skill.md` (System Prompt)
        Runner->>LLM: Gửi Prompt (Task + System)
        LLM-->>Runner: Markdown Response (String)
        Runner->>Runner: `extract_code()` (Regex Code)
        Runner->>Runner: Assemble: Extracted + Test Cases
        Runner->>Sandbox: POST `/api/v2/execute`
        Sandbox-->>Runner: Results (Exit code, stdout, stderr)
        Runner->>Disk: Write JSON Line record
    end
```

## 2. API Schema & Data Model qua các giai đoạn

Dưới đây là cấu trúc dữ liệu minh họa ở từng bước để bạn dễ hình dung:

### A. Raw Dataset (`HuggingFace HumanEval`)
Mỗi bản ghi được fetch về có schema sau:
```json
{
  "task_id": "HumanEval/0",
  "prompt": "def has_close_elements(numbers: List[float], threshold: float) -> bool:\n    \"\"\" Check if in given list of numbers, are any two numbers closer to each other than \n    given threshold.\n    \"\"\"",
  "entry_point": "has_close_elements",
  "canonical_solution": "...",
  "test": "def check(candidate):\n    assert candidate([1.0, 2.0, 3.0], 0.5) == False..."
}
```

### B. LLM Interaction Pipeline (LangSmith Tracing)
- **Input (Prompt gộp)**: Mặc định sẽ đính kèm quy tắc từ `Skill.md` bắt AI phải trả về trong block ` ```python `.
- **Output thô (Gemini)**:
```markdown
Dưới đây là hàm bạn yêu cầu:
```python
import math
def has_close_elements(numbers, threshold):
    for i in range(len(numbers)):
        for j in range(i+1, len(numbers)):
            if abs(numbers[i] - numbers[j]) < threshold:
                return True
    return False
```
```

### C. Execution Payload (Gửi tới Piston Sandbox)
Sau khi Regex ghép mã từ LLM và test code lại. Runner sẽ thực thi lệnh call POST vào `http://piston:2000/api/v2/execute`. Cấu hình payload như sau:
```json
{
  "language": "python",
  "version": "3.11.0",
  "files": [
    {
      "content": "import math\ndef has_close_elements(...):\n...\n\n# --- Test block ---\ndef check(candidate):\n...\ncheck(has_close_elements)\n"
    }
  ]
}
```

### D. Piston Execution Response
Piston trả kết quả thực thi (Exit code `0` nghĩa là pass các biểu thức `assert` trong test script).
```json
{
  "language": "python",
  "version": "3.11.0",
  "run": {
    "stdout": "",
    "stderr": "",
    "code": 0,
    "signal": null,
    "output": ""
  }
}
```

### E. Output File (`results.jsonl`)
File lưu trữ cuối cùng, theo chuẩn stream mỗi dòng 1 JSON valid:
```json
{"task_id": "HumanEval/0", "run_idx": 0, "passed": true, "error_type": null, "exit_code": 0}
{"task_id": "HumanEval/0", "run_idx": 1, "passed": false, "error_type": "RuntimeError", "exit_code": 1}
...
```

---

## 3. Khắc phục lỗi Piston Debugging

1. **Clean up Orphan Containers**: Lệnh `docker compose down --remove-orphans` đã được tự động chạy để dọn sạch rác mồ côi giúp bạn bên dưới Terminal. 

2. **Cách Test API Piston độc lập không qua Python Runner**:
Khởi chạy riêng lẻ Piston container để test kết nối:
```bash
docker compose up -d piston
```

Sau đó ở host, bạn có thể chạy Curl để kiểm tra xem API gói cài đặt nó đã thông suốt chưa (chờ khoảng 2 3 giây nếu container vừa lên):
```bash
curl -X POST http://localhost:2000/api/v2/packages \
  -H "Content-Type: application/json" \
  -d '{"language": "python", "version": "3.11.0"}'
```

Nếu trả về HTTP 200 mà không lỗi `Failed to connect`, có nghĩa là container chạy rất mượt nhưng bị kẹt mạng khi kết hợp. Lúc này bạn có thể chạy `python runner.py` ở **ngoài host (không cần qua Docker Runner nữa)** (hãy nhớ xóa dòng code `os.getenv("PISTON_API_URL")` đổi lại thành `"http://localhost:2000"` nếu chạy ngoài host).

---

## 4. How `Skill` works in this Evaluation framework
Usually, in interactive Chatbot agents, a "Skill" is a dynamic tool that the LLM decides to fetch and execute during a conversation.

However, in our **Offline Evaluation Pipeline**, we do not let the model choose dynamically. Instead, the `Skill` acts as a **Static System Prompt / Roleplay Sandbox**. 
Chúng ta thực hiện nạp file `.agent/skills/code-generation-mock/Skill.md` và gắn chết văn bản đó vào trước mỗi Task Prompt từ HumanEval. Điều này mô phỏng một "Kỹ năng lập trình" cụ thể, lèo lái con AI nhả code bám chặt theo format chuẩn mà Test Runner đang định dạng Regex (ví dụ: Phải bọc trong block Markdown \`\`\`python).

## 5. FAQ
**Tôi chưa thấy lần nào test fail, do Model quá khoẻ hay do Bài toán dễ?** 
- Thực chất là bộ `openai_humaneval` chứa khoảng 164 bài. Những bài đầu (`HumanEval/0`, `HumanEval/1`...) cực kỳ dễ (ví dụ: Filter numbers, Separate parenthesis). Các model khủng như `Gemini 2.5 Flash` hay `Gemma 27B` có Pass@1 rate cực cao (toàn trên 85-90%) nên càn quét những bài này 100% là chuyện bình thường. 
- Để model lộ điểm yếu, bạn phải tăng `--limit` lên khoảng `80`, hoặc random shuffle dataset để nó bốc vào những bài thuật toán loằng ngoằng phía sau!
