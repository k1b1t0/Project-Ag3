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

    // >>> AI CODE HERE <<<
    // Thuc hien dong bo contact den CRM voi retry, timeout va xu ly loi
    const { sync_id, contact_id, email, name, phone, metadata } = job;
    const headers = { Authorization: `Bearer ${CRM_API_KEY}` };
    const payload = { email, name, phone, metadata };
    const makeRequest = async () => {
      if (!contact_id) {
        // Tao moi contact
        return axios.post(`${CRM_URL}/contacts`, payload, { headers, timeout: CRM_TIMEOUT_MS });
      } else {
        // Cap nhat contact
        return axios.put(`${CRM_URL}/contacts/${contact_id}`, payload, { headers, timeout: CRM_TIMEOUT_MS });
      }
    };
    // Ham thuc hien request voi retry cho 5xx hoac loi mang
    const requestWithRetry = async () => {
      let attempt = 0;
      while (true) {
        try {
          return await makeRequest();
        } catch (err) {
          const status = err.response ? err.response.status : null;
          // Neu status la 5xx hoac khong co response (loi mang) thi retry
          if ((status && status >= 500) || !status) {
            if (attempt < MAX_RETRIES) {
              attempt++;
              console.log(`>> Retry ${attempt}/${MAX_RETRIES} sau loi ${status || 'network error'}`);
              await sleep(RETRY_DELAY_MS);
              continue;
            }
          }
          // Neu khong phai retry, bo qua
          throw err;
        }
      }
    };
    try {
      const response = await requestWithRetry();
      const crm_id = response.data && (response.data.id || response.data.crm_id || null);
      const operation = contact_id ? 'updated' : 'created';
      console.log(`>> Dong bo thanh cong: ${operation}`);
      return { sync_id, isError: false, crm_id, operation, output: response.data };
    } catch (err) {
      // Xu ly loi tu response
      if (err.response) {
        const status = err.response.status;
        // 409 khi tao moi, kiem tra contact da ton tai
        if (status === 409 && !contact_id) {
          try {
            const getResp = await axios.get(`${CRM_URL}/contacts?email=${encodeURIComponent(email)}`, { headers, timeout: CRM_TIMEOUT_MS });
            const contacts = getResp.data;
            if (Array.isArray(contacts) && contacts.length > 0) {
              const existing = contacts[0];
              const crm_id = existing.id || existing.crm_id || null;
              console.log('>> Contact da ton tai, bo qua dong bo');
              return { sync_id, isError: false, crm_id, operation: 'skipped', output: existing };
            } else {
              console.log('>> Khong tim thay contact sau 409, dong bo that bai');
              return { sync_id, isError: true, crm_id: null, operation: 'failed', output: err.response.data };
            }
          } catch (getErr) {
            console.log('>> Loi khi tim kiem contact sau 409');
            return { sync_id, isError: true, crm_id: null, operation: 'failed', output: getErr.response ? getErr.response.data : getErr.message };
          }
        }
        // Loi 4xx khac --> abort ngay
        if (status >= 400 && status < 500) {
          console.log(`>> Loi 4xx (${status}), khong thuc hien tiep`);
          return { sync_id, isError: true, crm_id: null, operation: 'failed', output: err.response.data };
        }
      }
      // Neu khong co response hoac loi khac, tra ve that bai
      console.log('>> Loi khong xac dinh, dong bo that bai');
      return { sync_id, isError: true, crm_id: null, operation: 'failed', output: err.message };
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
