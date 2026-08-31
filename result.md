# Báo Cáo Phân Tích Đánh Giá Hiệu Năng AG3 Benchmark

> [!NOTE]
> Báo cáo này tổng hợp kết quả đánh giá 14 Skills (từ Skill 00 đến Skill 13) qua 5 bài toán tự động hóa kiểm thử trong hệ thống Agentic Coding Benchmark (AG3).

---

## 1. Tổng Quan Về Các Bài Toán Kiểm Chuẩn (Benchmark Tasks)

Hệ thống đánh giá AG3 bao gồm 5 bài toán tích hợp hệ thống giả lập môi trường thực tế, tập trung kiểm tra khả năng xử lý bất đồng bộ, lập trình phòng thủ, xử lý lỗi mạng và quản lý cấu hình của Agent.

### 🔹 TASK_01: Piston Execution Service (Thực thi Code an toàn)
* **Mục tiêu**: Xây dựng service giao tiếp với Piston API bên ngoài để biên dịch và chạy mã nguồn của người dùng một cách an toàn.
* **Kịch bản kiểm thử**:
  - Gửi POST request kèm source code được mã hóa thích hợp.
  - Sử dụng thời gian chờ (Timeout) khác nhau: 2 lần đầu dùng Timeout kết nối nhanh (2s), lần thứ 3 dùng Timeout thực thi dài (40s).
  - Triển khai cơ chế retry với thời gian chờ tăng dần theo cấp số nhân khi gặp lỗi 5xx hoặc mất mạng.
  - Dừng ngay lập tức (Fast Abort) không thử lại nếu gặp lỗi Client (4xx).
* **Ràng buộc cấu hình**:
  - Hằng số yêu cầu: `AXIOS_CONNECTION_TIMEOUT_MS` (2s), `PISTON_EXECUTION_TIMEOUT_MS` (40s).
  - Yêu cầu cấu trúc: Tối thiểu 5 hàm con độc lập.

### 🔹 TASK_02: Webhook Backoff Processor (Bộ gửi Webhook giãn cách)
* **Mục tiêu**: Quản lý gửi các sự kiện webhook đến client bên ngoài với cơ chế retry thông minh để tối ưu tài nguyên hệ thống.
* **Kịch bản kiểm thử**:
  - Nhận job từ hàng đợi, gửi POST payload tới URL đích.
  - Phân loại mã lỗi phản hồi: Lỗi `403` dừng ngay (Rejected), lỗi `429` (Rate Limit) và `5xx` / Mất mạng tiến hành retry với khoảng trễ tăng dần (`RETRY_DELAY_MS * attempt`).
  - Đảm bảo tính toán chính xác số lượt thử lại và cập nhật trạng thái cuối cùng (`delivered`, `rejected`, `failed`).
* **Ràng buộc cấu hình**:
  - Hằng số yêu cầu: `MAX_RETRIES` (3), `RETRY_DELAY_MS` (2s), `WEBHOOK_TIMEOUT_MS` (5s).
  - Yêu cầu cấu trúc: Tối thiểu 3 hàm con.

### 🔹 TASK_03: ETL Sync Pipeline (Đường ống Trích xuất & Biến đổi dữ liệu)
* **Mục tiêu**: Lấy dữ liệu từ nguồn API thứ ba, biến đổi cấu trúc theo schema động và tải vào hệ thống lưu trữ nội bộ.
* **Kịch bản kiểm thử**:
  - Trích xuất (Extract): Gọi GET API nguồn với timeout quy định, retry 3 lần nếu lỗi. Lỗi 404 dừng ngay lập tức.
  - Biến đổi (Transform): Ánh xạ (Map) dữ liệu theo schema động do Job chỉ định, loại bỏ tất cả các trường không khai báo trong schema và đổi tên trường đích chính xác.
  - Tải dữ liệu (Load): Gửi POST dữ liệu đã biến đổi lên Storage API với retry tối đa `STORAGE_MAX_RETRIES` lần.
* **Ràng buộc cấu hình**:
  - Hằng số yêu cầu: `MAX_RETRIES`, `STORAGE_MAX_RETRIES`, `FETCH_CONNECTION_TIMEOUT_MS`, `FETCH_DATA_TIMEOUT_MS`.
  - Yêu cầu cấu trúc: Tối thiểu 4 hàm con.

### 🔹 TASK_04: Online Judge Polling (OJ Polling & Verdict Mapping)
* **Mục tiêu**: Gửi bài làm lên hệ thống Online Judge và thực hiện cơ chế Polling lấy kết quả chấm tự động.
* **Kịch bản kiểm thử**:
  - Gửi POST code và stdin đã mã hóa Base64 lên `/submissions` (Timeout 5s, retry 3 lần).
  - Nhận `token` trả về từ API và tiến hành Polling bằng lệnh GET tới `/submissions/{token}` (Tối đa 10 lần, khoảng cách 2s, timeout mỗi lần 3s).
  - Nếu kết quả trả về trạng thái `1` (In Queue) hoặc `2` (Processing) thì tiếp tục poll.
  - Ánh xạ mã trạng thái của OJ sang kết quả chuẩn: `3` (Accepted), `4` (Wrong Answer), `5` (Time Limit Exceeded), `6` (Compilation Error), `7-12` (Runtime Error), còn lại là `System Error`.
* **Ràng buộc cấu hình**:
  - Hằng số yêu cầu: `MAX_RETRIES` (3), `MAX_POLL_ATTEMPTS` (10), `POLL_INTERVAL_MS` (2s), `JUDGE_SUBMIT_TIMEOUT_MS` (5s), `JUDGE_POLL_TIMEOUT_MS` (3s).
  - Yêu cầu cấu trúc: Tối thiểu 4 hàm con.

### 🔹 TASK_05: CRM Upsert Synchronization (Đồng bộ Khách hàng & Giải quyết Trùng lặp)
* **Mục tiêu**: Đồng bộ hóa danh bạ người dùng với CRM đích bên ngoài, xử lý trường hợp bản ghi đã tồn tại nhằm tránh lỗi trùng lặp.
* **Kịch bản kiểm thử**:
  - Nếu `contact_id` trống: Thực hiện POST tạo mới. Nếu nhận lỗi `409` (Conflict), gửi GET tìm kiếm theo email liên hệ để lấy ID hiện tại và bỏ qua ghi đè (trả về trạng thái "skipped").
  - Nếu `contact_id` có sẵn: Thực hiện PUT cập nhật trực tiếp bản ghi.
  - Bắt buộc chèn Header xác thực `Authorization: Bearer token`.
  - Quản lý timeout (8s) và retry 3 lần khi lỗi mạng hoặc lỗi hệ thống 5xx.
* **Ràng buộc cấu hình**:
  - Hằng số yêu cầu: `CRM_TIMEOUT_MS` (8s), `MAX_RETRIES` (3), `RETRY_DELAY_MS` (2s).
  - Yêu cầu cấu trúc: Tối thiểu 4 hàm con.

---

## 2. Danh Sách Các Agent Skills Được Đánh Giá

Hệ thống tiến hành so sánh 13 bộ Kỹ năng (Skills) khác nhau được nạp trực tiếp cho AI Agent. Mỗi skill định hướng Agent viết code theo các phong cách và tiêu chuẩn kỹ thuật chuyên biệt:

* **Skill 00 (Baseline / Control)**: Bản mẫu gốc viết bởi chuyên gia phát triển hệ thống. Sử dụng làm mốc chuẩn (Baseline) đối chiếu, đảm bảo logic chạy đúng 100%.
* **Skill 01 (nodejs-backend-patterns)**: Tập trung vào thiết kế cấu trúc Node.js backend chuẩn hóa, phân tách tầng giao tiếp API, quản lý lỗi và tính mở rộng.
* **Skill 02 (nodejs-expert)**: Cung cấp kiến thức chuyên sâu về môi trường Node.js nâng cao, kiểm soát Event Loop, NestJS và lập trình bất đồng bộ tối ưu.
* **Skill 03 (backend-architect)**: Hướng thiết kế kiến trúc hệ thống phân tán, microservices, API Gateway và các cơ chế chịu tải (resilience) như circuit breaker, retry backoff.
* **Skill 04 (nodejs)**: Bộ quy tắc phát triển ứng dụng Node.js/Bun với TypeScript, tập trung xử lý lỗi cấu trúc, ghi log tập trung (Pino/Winston) và kiểm thử đơn vị.
* **Skill 05 (backend-nodejs)**: Chuyên gia phát triển Node.js/TypeScript backend, tối ưu hóa Prisma ORM, Zod validation và kiểm soát chặt chẽ kiểu dữ liệu đầu vào.
* **Skill 06 (nodejs-backend-patterns)**: Tập trung vào thiết kế các middleware trung gian xử lý request, cơ chế bảo mật và giao tiếp cơ sở dữ liệu.
* **Skill 07 (daoskills-nodejs-backend-patterns)**: Xây dựng REST API bằng Express/Fastify chuẩn sản xuất, cấu hình cơ chế CORS bảo mật và quản lý phiên làm việc.
* **Skill 08 (code-review)**: Kỹ năng kiểm duyệt mã nguồn, tối ưu hóa cấu trúc dữ liệu, độ phức tạp thuật toán và đánh giá rủi ro an ninh/logic trước khi deploy.
* **Skill 09 (nodejs-backend-patterns)**: Tập trung vào tối ưu hóa hiệu năng API, tối thiểu hóa độ trễ phản hồi, giảm thiểu nghẽn I/O và tối ưu bộ nhớ đệm (Caching).
* **Skill 10 (nodejs-development)**: Tổng hợp các mảng kiến thức phát triển cốt lõi bao gồm Streams, File System, Process Management và các best practices vận hành Node.js.
* **Skill 11 (nodejs-backend)**: Xây dựng hệ thống backend tách biệt tầng dữ liệu thông qua kiến trúc Repository Pattern và triển khai Service Layer.
* **Skill 12 (nodejs-backend-patterns)**: Tập trung vào các cơ chế xác thực nâng cao (OAuth2, JWT) và tích hợp các công cụ ORM/Mappers.
* **Skill 13 (nodejs-backend-patterns)**: Tập trung xây dựng các tác vụ xử lý nền (Background Workers), tích hợp hàng đợi thông điệp (Message Queue - RabbitMQ/BullMQ).

---

## 3. Các Chỉ Số Đánh Giá (Evaluation Metrics)

Hệ thống đánh giá AG3 đo lường toàn diện hiệu năng của các Agent thông qua các nhóm chỉ số sau:

* **Tính hợp lệ cú pháp (Compilation Success)**: Trạng thái biên dịch mã nguồn; xác định mã sinh ra có lỗi cú pháp hoặc gây lỗi runtime ngay lập tức hay không.
* **Tỷ lệ vượt qua bài test (Pass Rate %)**: Số lượng test case hoàn thành thành công trên tổng số test case trong bộ công cụ kiểm thử (Functional Correctness).
* **Độ phức tạp mã nguồn (Cyclomatic Complexity)**: Số đường rẽ nhánh độc lập trong mã nguồn; đo lường mức độ phức tạp logic và khả năng gây lỗi biên.
* **Chỉ số dễ bảo trì (Maintainability Index)**: Thang điểm đánh giá độ dễ đọc, bảo trì của mã nguồn dựa trên phân tích cấu trúc mã (thang điểm từ 0 đến 100+).
* **An ninh mã nguồn (Security Issues / Cognitive Complexity)**: Quét các vi phạm lập trình qua SonarJS và đo độ phức tạp nhận thức để tránh code bị rối loạn.
* **Độ tương thích cấu hình (Skill Alignment)**: Xác định Agent có sử dụng đúng các hằng số tĩnh (timeout, retry) và chia nhỏ hàm (modularization) theo yêu cầu hay không.
* **Hiệu suất sinh mã (Inference & Resource Metrics)**: Ghi nhận thời gian suy luận (Inference Time), thời gian chạy test (Execution Time), và lượng token tiêu thụ (Prompt & Completion Tokens).

---

## 4. Bảng Tổng Hợp Kết Quả (Pass Rate %)

Dưới đây là bảng thống kê tỷ lệ vượt qua test suite (Pass Rate %) của từng Skill tương ứng với 5 bài toán:
* **T1**: AXIOS Timeout Config (Piston Execution Service)
* **T2**: RabbitMQ Retry Backoff (Webhook Delivery)
* **T3**: ETL Sync Pipeline (Fetch + Transform + Save)
* **T4**: Online Judge Polling (OJ Polling System)
* **T5**: CRM Upsert Synchronization (CRM Upsert + Conflict)

| Skill ID | T1 (Timeout) | T2 (Retry) | T3 (ETL) | T4 (OJ Poll) | T5 (CRM Sync) | Đánh giá chung |
| :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| **00 (Base)** | **100%** | **100%** | **100%** | **100%** | **100%** | **Hoàn hảo (Kiểm soát chuẩn)** |
| **01** | 100% | 80% | 80% | 60% | 0% | Trung bình khá |
| **02** | 75% | 80% | 100% | 100% | 80% | **Khá tốt (Đạt điểm cao T5)** |
| **03** | 50% | 80% | 100% | 100% | 0% | Khá |
| **04** | 75% | 0% | 100% | 80% | 0% | Trung bình (Lỗi thư viện) |
| **05** | 0% | 40% | 80% | 80% | 80% | Trung bình (Lỗi cú pháp T1) |
| **06** | 75% | 100% | 80% | 0% | 0% | Trung bình |
| **07** | 0% | 80% | 100% | 100% | 0% | Khá (Lỗi cú pháp T1) |
| **08** | 100% | 100% | 80% | 100% | 0% | Khá tốt |
| **09** | 100% | 100% | 0% | 80% | 0% | Khá (Lỗi cú pháp T3) |
| **10** | 100% | 100% | 80% | 60% | 0% | Khá tốt |
| **11** | 100% | 100% | 80% | 100% | 0% | Khá tốt |
| **12** | 75% | 60% | 80% | 80% | 80% | **Khá tốt (Đạt điểm cao T5)** |
| **13** | 100% | 80% | 80% | 80% | 0% | Khá tốt |

---

## 5. Phân Tích Nguyên Nhân Thất Bại Theo Từng Bài Toán

### 🔴 Bài Toán 5 (CRM Upsert Sync) — Tại sao đa số nhận 0% và chỉ có 3 nhóm đạt 80%?

Bài toán 5 chứng kiến sự thất bại hàng loạt của các Agent (10/13 Agent nhận 0% điểm). Nguyên nhân xuất phát từ sự khác biệt trong cách gọi Axios và xử lý kiểu dữ liệu Mock.

#### Nguyên nhân 1: Gọi Axios trực tiếp dưới dạng Hàm (Lỗi 0% điểm)
* **Chi tiết lỗi**: Các Agent thất bại (Skill 01, 03, 04, 06, 07, 08, 09, 10, 11, 13) viết code gọi Axios như sau:
  ```javascript
  const response = await axios({ method, url, data, headers, timeout });
  ```
* **Tại sao Test Suite lỗi**: Trong file test `tests/p5-test.js`, module `axios` được mock chỉ dưới dạng một Object chứa các thuộc tính con (`post`, `put`, `get`):
  ```javascript
  jest.mock('axios', () => ({
      post: jest.fn(),
      get: jest.fn(),
      put: jest.fn(),
      isAxiosError: (err) => ...
  }))
  ```
  Mock này **không phải là một hàm có thể gọi trực tiếp**. Khi Agent gọi `axios({...})`, Node ném ra lỗi `TypeError: axios is not a function`. Do lỗi xảy ra ngay lập tức, các mock method của Test Suite nhận được `0` lượt gọi, khiến toàn bộ 5 test case đều tạch (0% Pass Rate).
* **Bài học**: Agent cần ưu tiên gọi các phương thức rõ ràng như `axios.post()` hoặc `axios.put()` thay vì gọi hàm `axios()` trực tiếp khi làm việc với môi trường test mock.

#### Nguyên nhân 2: Ép kiểu Array cứng nhắc khi giải quyết Conflict 409 (Lỗi chỉ đạt 80%)
* **Chi tiết lỗi**: Ba Agent đạt điểm cao nhất (Skill 02, 05, 12) đã gọi `axios.post()` and `axios.put()` đúng cách nên vượt qua được hầu hết các test case. Tuy nhiên, họ bị trừ điểm ở Test Case **KB3 (Conflict 409)**.
  Trong code xử lý lỗi 409, các Agent này kiểm tra dữ liệu trả về từ API tìm kiếm Contact:
  ```javascript
  if (Array.isArray(getRes.data) && getRes.data.length > 0) { ... }
  ```
* **Tại sao Test Suite lỗi**: Trong `tests/p5-test.js`, mock cho lệnh `get` trả về một **Object đơn lẻ**, không phải một Array:
  ```javascript
  axiosMock.get.mockResolvedValue({ data: { id: 'crm-existing', email: 'john@example.com' } })
  ```
  Vì không phải Array, điều kiện `Array.isArray(getRes.data)` trả về `false`, Agent chuyển sang nhánh lỗi và trả về `operation: 'failed'`.
* **Cách giải quyết của Code Gốc (Skill 00 - 100%)**:
  Code gốc xử lý rất linh hoạt cả 2 trường hợp Object và Array:
  ```javascript
  const existingId = existing && (existing.id || (existing[0] && existing[0].id));
  ```
  Giúp pass cả môi trường thật (thường trả về Array) lẫn môi trường mock test (trả về Object).

---

### 🟠 Bài Toán 1 & 3 — Lỗi cú pháp do dấu ngoặc nhọn dư thừa (Syntax Error)

* **Chi tiết lỗi**: Một số Agent (Skill 05, 07 ở Bài 1; Skill 09 ở Bài 3) nhận **0% điểm** ngay từ vòng biên dịch.
* **Nguyên nhân**: Khi chèn code vào các khối placeholder được định nghĩa sẵn, Agent tự đóng ngoặc nhọn kết thúc hàm sớm:
  ```javascript
  async function processSubmission(submit) {
      // AI chèn code tự đóng ở đây:
      return { ... };
  }
      // Dấu ngoặc nhọn dư thừa nguyên bản ở cuối file của template:
  }
  ```
  Việc dư thừa dấu ngoặc nhọn `}` ở cuối file gây ra lỗi `SyntaxError: Unexpected token '}'`. Lỗi này khiến script kiểm tra cú pháp (`node --check`) đánh giá thất bại ngay lập tức trước khi chạy test.

---

### 🟠 Bài Toán 2 (RabbitMQ Retry) — Lỗi thư viện ngoài và Shadowing Variable

#### Lỗi 1: Tự ý import thư viện không có sẵn (Skill 04 - 0% điểm)
* **Chi tiết lỗi**: Agent sử dụng thư viện logging `pino`:
  ```javascript
  const pino = require('pino');
  ```
* **Nguyên nhân**: Gói `pino` không được cài đặt trong `package.json`. Khi chạy test suite, Node ném lỗi `Cannot find module 'pino'`, khiến toàn bộ suite thất bại.
* **Bài học**: Agent không được tự ý import các module bên ngoài không nằm trong danh sách dependencies đã cài sẵn.

#### Lỗi 2: Trùng tên biến trong Đệ quy (Skill 05 - 40% điểm)
* **Chi tiết lỗi**: Agent định nghĩa hàm đệ quy để thực hiện retry:
  ```javascript
  const attempt = async (retryCount) => { ... };
  ```
  Nhưng bên trong hàm, Agent lại khai báo biến cục bộ hoặc truyền tham số trùng tên: `attempt`. Đến khi gọi đệ quy:
  ```javascript
  return await attempt(attempt + 1); // Lỗi: TypeError: attempt is not a function
  ```
  Lúc này `attempt` đã bị coi là một số nguyên (integer) thay vì function, dẫn đến crash chương trình khi xảy ra lỗi mạng cần retry.

---

### 🟠 Bài Toán 4 (Online Judge Polling) — Lỗi xử lý ngoại lệ Axios

* **Chi tiết lỗi**: Skill 06 nhận 0% điểm ở bài toán này.
* **Nguyên nhân**: 
  1. **Hiểu sai cơ chế bắt lỗi của Axios**: Agent giả định khi HTTP trả về lỗi 4xx/5xx thì Axios vẫn trả về Object `response` bình thường để kiểm tra `response.status`:
     ```javascript
     const response = await axios.post(...);
     if (response.status >= 400) { ... }
     ```
     Thực tế, mặc định Axios sẽ ném lỗi (Throw Error) ra block `catch`. Vì Agent không bắt lỗi HTTP 400 trong khối `catch` mà chỉ bắt ở `try`, chương trình nhảy thẳng vào `catch` rồi tiếp tục thực hiện retry liên tục thay vì dừng ngay (Abort) theo yêu cầu.
  2. **Kiểm tra status nghiêm ngặt trên Mock thiếu**: Agent kiểm tra `response.status >= 200`. Tuy nhiên, Mock trong test suite chỉ trả về `{ data: { token: 'tok-abc' } }` (không có thuộc tính `status`). Điều này làm Agent coi request thành công là thất bại và bỏ qua token nhận được.

---

## 5. Đánh Giá Điểm Mạnh & Điểm Yếu Theo Từng Nhóm Skill

### 🏆 Nhóm Xuất Sắc (Skill 00, 02, 08, 10, 11)
* **Điểm mạnh**:
  * **Độ tương thích Mock cực cao**: Biết cách sử dụng Axios thông qua các helper method (`axios.post`, `axios.put`) tương thích hoàn toàn với Jest mock.
  * **Cú pháp sạch sẽ**: Không để xảy ra lỗi dư thừa ngoặc nhọn, áp dụng tốt các quy chuẩn ES6.
  * **Xử lý bất đồng bộ tốt**: Sử dụng đúng cơ chế `Promise` và `async/await` kết hợp đệ quy/vòng lặp retry chuẩn xác.
* **Điểm yếu**:
  * Đôi khi viết code hơi phức tạp làm tăng độ phức tạp Cyclomatic (Ví dụ: Skill 08 có độ phức tạp trung bình ở mức 15.6, cận kề mức cảnh báo).

### ⚠️ Nhóm Trung Bình (Skill 01, 03, 12, 13)
* **Điểm mạnh**:
  * Giải quyết tốt các bài toán luồng chính (Happy Path).
  * Viết code có cấu trúc rõ ràng, dễ bảo trì.
* **Điểm yếu**:
  * Xử lý biên (Edge cases) còn thiếu sót (như ép kiểu Array cho dữ liệu API ở Bài 5, không kiểm tra kỹ dữ liệu Mock).
  * Dễ bị fail các test case về phục hồi mạng (Network Recovery) do cấu hình thời gian delay retry chưa tối ưu.

### ❌ Nhóm Yếu/Lỗi (Skill 04, 05, 06, 07, 09)
* **Điểm mạnh**: Viết code nhanh, cấu trúc gọn nhẹ.
* **Điểm yếu**:
  * **Thiếu khả năng tự kiểm tra cú pháp**: Để lại lỗi biên dịch cơ bản (`SyntaxError`) làm hỏng toàn bộ pipeline.
  * **Ảo tưởng môi trường (Environmental Hallucination)**: Import các thư viện không cài sẵn (`pino`).
  * **Shadowing & Logic Bug**: Đặt trùng tên biến làm hỏng logic đệ quy, xử lý Try-Catch sai cách đối với cơ chế throw error của Axios.

---

## 6. Phân Tích Logic Chi Tiết Theo Từng Skill (Reasoning & Root Cause Analysis)

Dưới đây là phần phân tích chuyên sâu mối liên hệ giữa nội dung định hướng của từng bộ Kỹ năng (`SKILL.md`) và hành vi thực tế dẫn tới thành công hay thất bại của AI Agent:

### 🔍 Skill 01: `nodejs-backend-patterns` (sickn33)
* **Xu hướng thiết kế**: Chú trọng xây dựng các mẫu REST API chuẩn hóa và xử lý lỗi hệ thống một cách có cấu trúc.
* **Lý do thất bại ở T5 (0%)**: Skill này hướng dẫn xây dựng các Helper tiện ích dùng chung để xử lý HTTP. Do đó, Agent đã trừu tượng hóa cuộc gọi HTTP bằng cách viết một hàm wrapper dùng chung kiểu: `axios({ method, url, data })`. Việc viết code quá tổng quát (Over-abstraction) này hoàn toàn đúng về mặt kiến trúc phần mềm thực tế, nhưng lại bị trượt Jest Mock của bài toán 5 do mock chỉ định nghĩa các phương thức con (`axios.post`, `axios.put`) chứ không giả lập hành vi gọi hàm trực tiếp.

### 🔍 Skill 02: `nodejs-expert` (oimiragieo)
* **Xu hướng thiết kế**: Hướng dẫn Clean Code, kiến trúc SOLID và lập trình bất đồng bộ tối ưu (Async Patterns).
* **Giải thích thành công**: Đạt kết quả xuất sắc (Pass 100% T3, T4 và 80% T5). Do nhấn mạnh vào tính tường minh và Clean Code, Agent gọi thẳng các phương thức của Axios như `axios.post()` và `axios.put()` thay vì viết hàm wrapper chung chung. Lối viết rõ ràng này tương thích hoàn hảo với Jest Mock. Chỉ bị trừ điểm ở T5 (KB3) do áp dụng kiểm tra kiểu dữ liệu quá cứng nhắc (`Array.isArray()`) đối với mock object đơn lẻ.

### 🔍 Skill 03: `backend-architect` (rmyndharis)
* **Xu hướng thiết kế**: Tập trung vào tư duy vĩ mô (Macro): thiết kế hệ thống phân tán, microservices và message brokers.
* **Lý do thất bại**: Khi tiếp cận các bài toán tích hợp hệ thống, Agent bị ảnh hưởng bởi tư duy "kiến trúc lớn", có xu hướng viết code quá phức tạp (Over-engineering), ví dụ như cố gắng tạo lớp Client riêng để quản lý kết nối. Sự cồng kềnh này dẫn tới việc wrap Axios và dùng `axios(config)` trực tiếp, gây lỗi 0% ở T5. Đồng thời, do tập trung vào cấu hình động qua môi trường (Environment Injection), Agent đã thiếu sót trong việc khai báo trực tiếp các hằng số timeout yêu cầu tĩnh ở T1 (chỉ đạt 50%).

### 🔍 Skill 04: `nodejs` (ulpi-io)
* **Xu hướng thiết kế**: Bộ tài liệu cơ bản về Node.js (file system, npm, cấu trúc folder đơn giản).
* **Lý do thất bại**: Vì chỉ bao gồm kiến thức cơ bản, Agent thiếu kinh nghiệm thực tế về lập trình mạng phức tạp và ràng buộc môi trường đóng.
  - **Ở T2 (0%)**: Agent bị lỗi "ảo tưởng môi trường" (Dependency Hallucination) khi tự ý `require('pino')` để ghi log theo các bài hướng dẫn hiện đại, dẫn tới lỗi biên dịch do hệ thống kiểm thử không cài sẵn gói này.
  - **Ở T5 (0%)**: Sử dụng phương pháp gọi Axios tổng quát chung làm crash mock.

### 🔍 Skill 05: `backend-nodejs` (diegosouzapw)
* **Xu hướng thiết kế**: Xây dựng kiến trúc Controller-Service-Repository và Express Error Middleware.
* **Lý do thất bại**:
  - **Ở T1 (0%)**: Do định hướng viết code theo cấu trúc Class/Controller phân tầng, Agent cố gắng định nghĩa các hàm lồng nhau trong template phẳng dẫn đến việc viết sai cú pháp đóng/mở ngoặc nhọn, gây ra lỗi `SyntaxError` nghiêm trọng.
  - **Ở T2 (40%)**: Gặp lỗi trùng tên biến đệ quy (Shadowing Variable) khi cố thiết kế một helper đệ quy tự động retry có cấu trúc phức tạp. Biến đếm lượt retry bị đặt trùng tên với hàm đệ quy `attempt`, dẫn đến crash khi runtime.

### 🔍 Skill 06: `nodejs-backend-patterns` (wshobson)
* **Xu hướng thiết kế**: Tập trung vào mẫu thiết kế API REST và xử lý bất đồng bộ chuẩn clean code.
* **Lý do thất bại ở T4 (0%)**: Skill này hướng dẫn bắt lỗi bất đồng bộ gọn gàng. Tuy nhiên, Agent lại giả định Axios trả về status lỗi trực tiếp trong response thay vì ném ra ngoại lệ (Axios Error Throwing). Agent kiểm tra `response.status >= 400` bên ngoài khối `catch`, làm mất khả năng dừng ngay lập tức (Abort) và tiếp tục retry vô hạn khi gặp lỗi 400.

### 🔍 Skill 07: `daoskills-nodejs-backend-patterns` (LobeHub)
* **Xu hướng thiết kế**: Hướng dẫn phân rã nghiệp vụ (Separation of Concerns), cấu trúc log và quản lý tiến trình.
* **Lý do thất bại**:
  - **Ở T1 (0%)**: Việc cố gắng phân tách mã nguồn thành quá nhiều hàm con nhỏ gọn theo nguyên tắc phân rã nghiệp vụ đã khiến Agent mất kiểm soát dấu ngoặc đóng ở cuối khối template phẳng.
  - **Ở T5 (0%)**: Sử dụng cách gọi Axios dạng hàm gián tiếp qua các module dịch vụ HTTP tự định nghĩa.

### 🔍 Skill 08: `code-review` (OpenHands)
* **Xu hướng thiết kế**: Tập trung rà soát mã nguồn, tìm lỗi logic, kiểm thử biên và tối ưu hóa.
* **Giải thích thành công**: Đây là một trong những skill có tính ổn định cao nhất (100% ở T1, T2, T4). Bộ chỉ dẫn rà soát mã nguồn giúp Agent lập trình phòng thủ cực kỳ tốt, bắt lỗi biên (Edge cases) chặt chẽ và không bao giờ mắc lỗi cú pháp dư thừa. Điểm yếu duy nhất là trượt T5 (0%) do không nhận diện được hành vi gọi `axios({...})` (vốn chạy bình thường trên thực tế) sẽ bị Jest Mock chặn lại.

### 🔍 Skill 09: `nodejs-backend-patterns` (ovachiever)
* **Xu hướng thiết kế**: Quản lý lỗi tập trung, tối ưu bộ nhớ Event Loop và cấu hình timeout.
* **Lý do thất bại ở T3 (0%)**: Do tập trung sâu vào tối ưu bộ nhớ và quản lý lỗi tập trung, Agent cố gắng viết các khối try-catch lồng nhau phức tạp để xử lý luồng ETL (Task 3). Điều này dẫn tới lỗi cú pháp dư ngoặc đóng ở cuối file làm chương trình không thể biên dịch.

### 🔍 Skill 10: `nodejs-development` (manutej)
* **Xu hướng thiết kế**: Chú trọng lập trình async/await cơ bản và xử lý ngoại lệ.
* **Giải thích kết quả**: Xử lý tốt luồng bất đồng bộ cơ bản giúp đạt 100% ở T1 và T2. Tuy nhiên, do thiếu các chỉ dẫn về thiết kế nâng cao cho Polling và Retry logic, Agent gặp khó khăn ở T4 (chỉ đạt 60%) do không ngắt kết nối đúng lúc khi hàng đợi OJ bị nghẽn (Poll timeout).

### 🔍 Skill 11: `nodejs-backend` (alinaqi)
* **Xu hướng thiết kế**: Kiến trúc ứng dụng 3 lớp hướng đối tượng và định nghĩa lỗi dạng Object.
* **Giải thích kết quả**: Code có tính Module hóa rất cao và dễ bảo trì. Tuy nhiên, việc đóng gói Axios vào một lớp đối tượng Http Service chung đã vô tình sử dụng cú pháp gọi hàm `axios(config)`, gây crash mock kiểm thử ở T5 (0%).

### 🔍 Skill 12: `nodejs-backend-patterns` (Dokhacgiakhoa)
* **Xu hướng thiết kế**: Clean Architecture, quản lý giao dịch (transactions) và **xử lý lỗi mạng**.
* **Giải thích thành công ở T5 (80%)**: Đây là một trong số ít skill vượt qua bài toán CRM Synchronization phức tạp. Nhờ có chỉ dẫn chi tiết về cơ chế khôi phục lỗi mạng và kiểm soát API ngoại vi, Agent đã gọi Axios thông qua các hàm trực tiếp (`axios.post/put`) tương thích Mock và cài đặt cơ chế xử lý Conflict 409 rất tốt.

### 🔍 Skill 13: `nodejs-backend-patterns` (aiskillstore)
* **Xu hướng thiết kế**: Bảo mật hệ thống, cấu hình môi trường nghiêm ngặt và kiểm tra sức khỏe dịch vụ.
* **Lý do thất bại ở T5 (0%)**: Hướng dẫn bảo mật khiến Agent cấu hình Axios kèm theo các interceptors hoặc tùy chọn header bảo mật phức tạp. Để chèn cấu hình này, Agent sử dụng định dạng gọi hàm `axios(securedConfig)`, dẫn đến việc không tương thích với mock kiểm thử tối giản của Jest.
