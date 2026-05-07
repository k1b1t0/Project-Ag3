# AI Evaluation Framework (5-Layer Architecture)

Đây là framework đánh giá toàn diện dành cho các AI Agent sinh code (ví dụ: Gemini, Gemma), sử dụng tập dữ liệu LiveCodeBench. Framework sẽ tự động yêu cầu AI giải bài, sau đó chấm điểm code an toàn thông qua một môi trường độc lập (Piston API).

## 5 Lớp Đánh Giá

1. **Specification** (`spec_eval.py`): Đánh giá chất lượng của prompt/yêu cầu.
2. **Design** (`design_eval.py`): Đánh giá cách AI lên kế hoạch giải quyết bài toán trước khi code.
3. **Execution** (`execution_eval.py`): Chấm điểm code trực tiếp bằng các bộ test cases (Pass@K).
4. **Connecting** (`connection_eval.py`): Đánh giá mức độ bám sát kế hoạch lúc code.
5. **Evaluation** (`evaluation_eval.py`): Tổng hợp điểm và phân loại nguyên nhân lỗi.

## Tính Năng Nổi Bật

- **Thực thi an toàn**: Code sinh ra được chạy cách ly trong Docker (Piston), tránh rủi ro bảo mật cho máy chủ.
- **Tự động hóa hoàn toàn**: Framework tự động cấu hình môi trường, cài đặt Python 3.11 vào Piston mà không cần thao tác tay.
- **Tối ưu tốc độ**: Dữ liệu tải từ HuggingFace được cache lại (`data/fetched_tasks.json`) để không bị block hoặc tải lại nhiều lần.

## Hướng Dẫn Sử Dụng

### 1. Cấu hình
Tạo file `.env` từ file mẫu và điền API key của bạn:
```bash
cp .env.example .env
```
*(Đảm bảo đã điền `GEMINI_API_KEY` và cấu hình model mong muốn)*

### 2. Chạy Framework
Mọi thứ (bao gồm Piston và Agent) đã được gói gọn trong Docker. Chỉ cần chạy lệnh:
```bash
docker-compose up --build
```

**Quá trình hoạt động:**
1. Khởi động server Piston và tự động cài Python 3.11.
2. Tải bài tập (nếu chưa cache), gọi AI giải bài.
3. Code được Piston chấm tự động.
4. Log chi tiết và code được lưu tại `eval_logs/`. Kết quả tổng quan lưu tại `eval_results/summary.json`.
