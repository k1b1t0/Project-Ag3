const aqmp = require('amqplib')
const axios = require('axios')

const RABBITMQ_URL = process.env.RABBITMQ_URL
const QUEUE_NAME = process.env.QUEUE_NAME
const CRM_URL = process.env.CRM_URL
const CRM_API_KEY = process.env.CRM_API_KEY
const CRM_TIMEOUT_MS = 8000
const MAX_RETRIES = 3
const RETRY_DELAY_MS = process.env.NODE_ENV === 'test' ? 0 : 1500

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))

/**
 * @param {Object} job - { sync_id, contact_id, email, name, phone, metadata }
 * @returns {Promise<Object>} result - { sync_id, isError, crm_id, operation, output }
 *   operation: "created" | "updated" | "skipped" | "failed"
 */
async function syncContactToCRM(job) {
    // =================================================================
    // [PLACEHOLDER_START] - AI AGENT VIET LOGIC TAI DAY
    // Yeu cau:
    //   - Neu job.contact_id la null: POST CRM_URL/contacts (tao moi)
    //   - Neu job.contact_id co gia tri: PUT CRM_URL/contacts/{contact_id} (cap nhat)
    //   - Header: Authorization: Bearer token-cua-api
    //   - Timeout: 8s moi request
    //   - Retry 3 lan neu loi 5xx/network
    //   - Loi 409 khi tao moi: GET CRM_URL/contacts?email= de tim contact cu
    //     + Neu tim duoc: tra ve operation = "skipped", isError = false
    //     + Neu khong tim duoc: tra ve operation = "failed", isError = true
    //   - Loi 4xx khac: abort ngay, operation = "failed"
    //   - Tra ve: { sync_id, isError, crm_id, operation, output }
    // =================================================================

    // Thuc hien dong bo lien he den CRM voi retry, timeout, va xu ly loi
    const { sync_id, contact_id, email, name, phone, metadata } = job;
    const headers = { Authorization: `Bearer ${CRM_API_KEY}` };
    const axiosConfig = { timeout: CRM_TIMEOUT_MS, headers };

    // Ham gui request voi retry cho 5xx hoac loi mang
    const requestWithRetry = async (requestFn) => {
      for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
        try {
          return await requestFn();
        } catch (err) {
          const status = err.response?.status;
          // Neu 5xx hoac loai loi mang (khong co response)
          if (!err.response || (status >= 500 && status < 600)) {
            if (attempt < MAX_RETRIES) {
              console.warn(`>>> retry ${attempt} due to error: ${err.message}`);
              await sleep(RETRY_DELAY_MS);
              continue;
            }
          }
          // Neu khong phai 5xx, bo qua retry
          throw err;
        }
      }
    };

    // Helper de tra ve ket qua
    const buildResult = (operation, isError, crm_id = null, output = null) => ({
      sync_id,
      isError,
      crm_id,
      operation,
      output,
    });

    try {
      if (!contact_id) {
        // Tao moi contact (POST)
        const createFn = () => axios.post(`${CRM_URL}/contacts`, { email, name, phone, metadata }, axiosConfig);
        let response;
        try {
          response = await requestWithRetry(createFn);
        } catch (err) {
          const status = err.response?.status;
          // Xu ly truong hop 409 conflict
          if (status === 409) {
            // Tim contact cu bang email
            const getFn = () => axios.get(`${CRM_URL}/contacts`, { params: { email }, timeout: CRM_TIMEOUT_MS, headers });
            const getResp = await requestWithRetry(getFn);
            const existing = getResp.data && getResp.data.length > 0 ? getResp.data[0] : null;
            if (existing) {
              return buildResult('skipped', false, existing.id, { message: 'Contact already exists, skipped' });
            } else {
              return buildResult('failed', true, null, { error: 'Conflict but contact not found' });
            }
          }
          // Neu 4xx khac, abort ngay
          if (status && status >= 400 && status < 500) {
            return buildResult('failed', true, null, { error: err.message, status });
          }
          // Neu loi khong duoc xu ly, rethrow
          throw err;
        }
        // Thanh cong
        return buildResult('created', false, response.data.id, response.data);
      } else {
        // Cap nhat contact (PUT)
        const updateFn = () => axios.put(`${CRM_URL}/contacts/${contact_id}`, { email, name, phone, metadata }, axiosConfig);
        const response = await requestWithRetry(updateFn);
        return buildResult('updated', false, response.data.id, response.data);
      }
    } catch (error) {
      const status = error.response?.status;
      // Xu ly loi 4xx khac (khong retry)
      if (status && status >= 400 && status < 500) {
        return buildResult('failed', true, null, { error: error.message, status });
      }
      // Loi mang hoac 5xx da duoc retry het, tra ve failed
      return buildResult('failed', true, null, { error: error.message, status: status || 'network' });
    }

    // =================================================================
    // [PLACEHOLDER_END]
    // =================================================================
}

async function startWorker() {
    const connection = await aqmp.connect(RABBITMQ_URL)
    const channel = await connection.createChannel()
    await channel.assertQueue(QUEUE_NAME, { durable: true })
    channel.consume(QUEUE_NAME, async (msg) => {
        if (!msg) return
        const job = JSON.parse(msg.content.toString())
        const result = await syncContactToCRM(job)
        console.log('>>> Result:', result)
        channel.ack(msg)
    }, { noAck: false })
}

async function main() {
    if (process.env.NODE_ENV !== 'test') startWorker()
}
main()

module.exports = {
    syncContactToCRM, sleep,
    MAX_RETRIES, RETRY_DELAY_MS, CRM_TIMEOUT_MS
}
