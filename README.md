# AI Agent Evaluation Framework (5-Layer)

Framework đánh giá toàn diện dành cho các AI Agent sinh code, tích hợp chấm điểm an toàn qua Piston API và hỗ trợ quản lý môi trường bằng `uv`.

## 📊 Trạng thái 5 Lớp Đánh Giá

| Layer | Module | Trạng thái | Ghi chú |
| :--- | :--- | :--- | :--- |
| **1. Specification** | `spec_eval.py` | 🟡 WIP / Mock | Hiện tại dùng điểm cố định (0.8). |
| **2. Design** | `design_eval.py` | 🟡 WIP / Mock | Hiện tại dùng điểm cố định (0.8). |
| **3. Connecting** | `connection_eval.py` | 🟡 Hoàn thiện | Tính toán dựa trên tỉ lệ thành công của Tool Calls nhưng chưa có Tool cụ thể trong test. |
| **4. Execution** | `execution_eval.py` | ✅ Hoàn thiện | Chấm điểm code thực tế qua Piston API (Python 3.13). |
| **5. Evaluation** | `evaluation_eval.py` | ✅ Hoàn thiện | Tổng hợp điểm, phân loại lỗi và xuất báo cáo Rich. |

## 🚀 Hướng Dẫn Khởi Động

### 1. Cấu hình môi trường
Sao chép file mẫu và điền `GEMINI_API_KEY`:
```bash
cp .env.example .env
```

### 2. Cách chạy (Chọn 1 trong 2)

#### Cách A: Sử dụng `uv` (Khuyên dùng cho Development)
Yêu cầu đã cài đặt [uv](https://github.com/astral-sh/uv).
1. Khởi động Piston (bắt buộc để chấm code):
   ```bash
   docker compose up -d piston
   ```
2. Chạy framework:
   ```bash
   uv run main.py
   ```

#### Cách B: Sử dụng Docker (Full Container)
Chạy toàn bộ hệ thống (Piston + Runner) trong môi trường cô lập:
```bash
docker compose up --build
```

## 📝 Kết quả mẫu (Console Output)

Khi chạy xong, bạn sẽ nhận được bảng tổng kết đẹp mắt nhờ thư viện `rich`:

```text
╭────────────────────────────────────────╮
│ Evaluation Report                      │
│ Date: 2026-05-07T14:49:24.085410+00:00 │
│ Skill Path: python-code-generation     │
│ Model: gemma-4-31b-it                  │
│ Tasks: 5 | Runs per Task: 2            │
╰────────────────────────────────────────╯
        Aggregate Metrics            Failure Attribution    
 Metric                    Value   Layer              Count 
 Overall Score Mean        0.53    Total Failed Runs  8     
 Specification Score Mean  0.80    Specification      0     
 Design Score Mean         0.80    Design             0     
 Connecting Score Mean     1.00    Connecting         0     
 Execution Score Mean      0.38    Execution          8     
 Accuracy (Tests Passed)   20.0%                            
 Consistency               80.0%                            
 Pass@1                    20.0%                            

               Detailed Run Results                
┏━━━━━━━━━┳━━━━━━┳━━━━━━━━┳━━━━━━┳━━━━━━┳━━━━━━━━━┓
┃ Run ID  ┃ Spec ┃ Design ┃ Conn ┃ Exec ┃ Overall ┃
┡━━━━━━━━━╇━━━━━━╇━━━━━━━━╇━━━━━━╇━━━━━━╇━━━━━━━━━┩
│ lcb_1_2 │ 0.80 │  0.80  │ 1.00 │ 1.00 │  0.96   │
│ lcb_3_1 │ 0.80 │  0.80  │ 1.00 │ 1.00 │  0.96   │
└─────────┴──────┴────────┴──────┴──────┴─────────┘
```

## 📂 Cấu trúc dự án
- `agent/`: Chứa runner và logic gọi LLM.
- `evaluation/`: Logic chấm điểm cho 5 tầng.
- `eval_logs/`: Lưu code sinh ra và log chi tiết từng run.
- `eval_results/`: Lưu file `summary.json` tổng hợp cuối cùng.
- `schemas/`: Định nghĩa Pydantic models cho dữ liệu.
