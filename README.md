# AG3 Agent Benchmarking Framework

Hệ thống đo lường, đánh giá hiệu năng và kiểm chuẩn kỹ năng (Skill Alignment) dành cho AI Agent trên 5 kịch bản tích hợp hệ thống.

---

## 📂 Cấu trúc thư mục chính

- `tasks/`: Chứa mã nguồn bài toán giải mẫu (`worker.js`) và mẫu khung để Agent hoàn thiện (`worker-template.js`).
- `tests/`: Bộ test case Jest kiểm thử chức năng và các trường hợp lỗi mạng/edge cases cho từng bài toán.
- `logs/`: Nơi lưu nhật ký chạy chi tiết theo từng skill và bài toán dạng `report-X-Y-hhmmss.json`.
- `ag3/`: Nơi lưu kết quả đánh giá mới nhất của từng bài toán.
- `evaluate.js`: Bộ điều phối đánh giá động tích hợp phân tích AST (Complexity, LoC) và kiểm tra bảo mật tĩnh (ESLint).
- `tasks_config.json`: Cấu hình tập trung chỉ định các ràng buộc của từng bài toán (hằng số timeout, số lượng hàm tối thiểu).

---

## 🚀 Các lệnh thực thi (Commands)

### 1. Đánh giá (Evaluation & Benchmark)

#### Chạy đánh giá đơn lẻ một bài toán cụ thể:
```bash
pnpm evaluate <đường_dẫn_file> <MÃ_TASK> [options]
```
Ví dụ:
```bash
pnpm evaluate tasks/p1/worker.js TASK_01 --skill outside-skill-01
```

#### Chạy đánh giá hàng loạt cả 5 bài toán:
```bash
pnpm evaluate --skill <tên_hoặc_số_hiệu_skill>
```
Ví dụ:
```bash
pnpm evaluate --skill outside-skill-02
```
*Hệ thống sẽ tự động quét và chạy tuần tự cả 5 bài toán từ TASK_01 đến TASK_05.*

#### Các tùy chọn nâng cao (Options):
- `--skill <id>`: Đánh dấu số hiệu hoặc tên skill đang kiểm thử (Ví dụ: `--skill 1` hoặc `--skill outside-skill-01`).
- `--inferenceTimeMs <ms>`: Thời gian suy luận sinh code của Model (ms).
- `--promptTokens <count>`: Số lượng token đầu vào.
- `--completionTokens <count>`: Số lượng token đầu ra do Model sinh.

### ⚡ 2. Chạy Benchmark Tự Động Hàng Loạt (Multi-Skill Benchmark Orchestrator)

Để chạy đánh giá tự động cho nhiều skill (trong số 13 skill nằm tại `.agents/skills`) và cả 5 bài toán mà không để rò rỉ ngữ cảnh (phương pháp cô lập tuyệt đối):

```bash
./run_benchmark.sh [số_lượng_skill_muốn_chạy]
```

Ví dụ:
- Chạy thử nghiệm **1 skill đầu tiên** (TASK_01 đến TASK_05):
  ```bash
  ./run_benchmark.sh 1
  ```
- Chạy toàn bộ **13 skill**:
  ```bash
  ./run_benchmark.sh
  ```

#### Quy trình cô lập của `run_benchmark.sh`:
1. Sao lưu tạm thời toàn bộ tài nguyên kiểm thử (`tests/`, `evaluate.js`) và các skill ra ngoài thư mục `/home/kibito/Downloads/ag3-temp` để tránh AI "đọc trộm" test suite.
2. Với mỗi bài toán:
   - Dọn sạch workspace bằng `git reset --hard HEAD` và `git clean -fd`.
   - Copy file `worker-template.js` thành `worker.js`.
   - Chỉ chép duy nhất cấu hình của skill đang chạy vào thư mục `.agents/skills` để AI không biết các skill khác.
   - Gọi `agy` (Antigravity CLI) hoàn thiện code.
   - Khôi phục bộ kiểm thử và thực hiện đánh giá tĩnh + động.
   - Di chuyển kết quả code đã hoàn thiện và file log ra thư mục `/home/kibito/Downloads/ag3-temp` (dưới dạng `worker-X-Y.js`).
3. Khôi phục hoàn toàn workspace về trạng thái sạch sẽ ban đầu sau khi kết thúc.

---

### 🧪 2. Chạy Kiểm Thử Chức Năng (Jest Tests)

Nếu bạn chỉ muốn kiểm tra logic chạy đúng của code mà không cần chạy toàn bộ bộ quét tĩnh, độ phức tạp và bảo mật:

#### Chạy tất cả test suite:
```bash
npx jest
```

#### Chạy riêng lẻ test suite của một bài toán:
```bash
npx jest tests/p1-test.js
```
*(Thay thế `p1` bằng `p2`, `p3`, `p4`, `p5` để chạy các bài tương ứng).*

---

## 📊 Xem báo cáo trực quan (Dashboard Report)

Hệ thống cung cấp một bảng điều khiển (Dashboard) trực quan để phân tích, so sánh hiệu năng của 13 skill dưới dạng biểu đồ, bảng xếp hạng và lưới bản đồ nhiệt (Heatmap):

### Bước 1: Tổng hợp dữ liệu từ các file logs
Chạy lệnh sau để tự động quét toàn bộ thư mục `logs/` và xuất cơ sở dữ liệu tổng hợp:
```bash
pnpm report
```
Dữ liệu tổng hợp sẽ được lưu vào file `result/data.js`.

### Bước 2: Mở giao diện Dashboard
Bạn chỉ cần mở trực tiếp file `result/index.html` bằng trình duyệt Web bất kỳ trên hệ thống (không cần chạy web server):
```bash
# Mở trực tiếp bằng trình duyệt trên Linux:
xdg-open result/index.html
```

#### Các tính năng trên giao diện:
- **Heatmap Grid**: Bản đồ nhiệt thể hiện trực quan Pass Rate của 13 skills x 5 bài toán (Xanh = Đạt 100%, Vàng = Đạt một phần, Đỏ = Trượt hoặc lỗi cú pháp, Xám = Chưa chạy).
- **Bộ 4 chỉ số tổng hợp (Cards)**: Hiển thị ngay Skill tốt nhất, Tỉ lệ pass trung bình, Tổng API tokens tiêu thụ, và Tổng số lượt chạy hoàn hảo.
- **Biểu đồ Chart.js**: Biểu đồ so sánh tỉ lệ pass, chỉ số bảo trì (Maintainability Index), thời gian suy luận (Inference Speed) và lượng token tiêu thụ của từng skill.
- **Bảng xếp hạng thông minh (Summary Table)**: Cho phép sắp xếp động theo mọi trường (Pass Rate, Số bài giải được, Thời gian chạy, Số lượng Token, Complexity...) bằng cách nhấn vào tiêu đề cột.
- **Bảng chi tiết từng bài toán**: Phân tích chi tiết mức độ đáp ứng tiêu chuẩn của từng skill đối với từng bài toán (ví dụ: có sử dụng đúng hằng số timeout không, hàm có bị quá phức tạp không).

---

## 📈 Kết quả đầu ra (Output Logs)

- **Thư mục `ag3/`**: Chứa báo cáo tổng hợp mới nhất cho từng task (ví dụ `test_results_TASK_01_worker.json`).
- **Thư mục `logs/`**: Chứa lịch sử chạy chi tiết được lưu dưới dạng:
  `logs/report-X-Y-hhmmss.json`
  - **`X`**: Số hiệu hoặc tên skill truyền vào từ `--skill` (Mặc định: `no-skill`).
  - **`Y`**: Số hiệu bài toán (từ `1` đến `5`).
  - **`hhmmss`**: Thời gian lần chạy (Giờ-Phút-Giây).
