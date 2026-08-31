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

  const { sync_id, contact_id, email, name, phone, metadata } = job;
  const headers = { Authorization: `Bearer ${CRM_API_KEY}` };
  const timeout = CRM_TIMEOUT_MS;
  const payload = { email, name, phone, ...metadata };

  // ham goi request voi retry
  const requestWithRetry = async (method, url, data) => {
    let attempt = 0;
    while (true) {
      try {
        const resp = await axios({ method, url, data, headers, timeout });
        return resp;
      } catch (err) {
        const status = err.response?.status;
        // neu la loi mang hoac 5xx va chua het lan thu lai
        if (!err.response || (status >= 500 && status < 600)) {
          if (attempt < MAX_RETRIES) {
            attempt++;
            console.log(`>> loi ${status || 'network'}, thu lai lan ${attempt}`);
            await sleep(RETRY_DELAY_MS);
            continue;
          }
        }
        // neu khong the retry, bo qua loi
        throw err;
      }
    }
  };

  try {
    if (!contact_id) {
      // tao moi contact
      try {
        const resp = await requestWithRetry('post', `${CRM_URL}/contacts`, payload);
        const crm_id = resp.data.id;
        console.log('>> tao moi contact thanh cong', crm_id);
        return { sync_id, isError: false, crm_id, operation: 'created', output: resp.data };
      } catch (err) {
        const status = err.response?.status;
        // xu ly loi 409 - conflict
        if (status === 409) {
          console.log('>> conflict khi tao moi, tim contact cu bang email');
          try {
            const getResp = await axios.get(`${CRM_URL}/contacts`, { params: { email }, headers, timeout });
            if (Array.isArray(getResp.data) && getResp.data.length > 0) {
              const existing = getResp.data[0];
              console.log('>> tim thay contact cu, bo qua tao moi');
              return { sync_id, isError: false, crm_id: existing.id, operation: 'skipped', output: existing };
            }
            console.log('>> khong tim thay contact cu, tra ve loi');
            return { sync_id, isError: true, crm_id: null, operation: 'failed', output: err.response?.data };
          } catch (e) {
            return { sync_id, isError: true, crm_id: null, operation: 'failed', output: e.response?.data };
          }
        }
        // loi 4xx khac hoac loi khong retry duoc
        if (status && status >= 400 && status < 500) {
          console.log('>> loi 4xx khi tao moi, dung lai', status);
          return { sync_id, isError: true, crm_id: null, operation: 'failed', output: err.response?.data };
        }
        // neu la loi khong duoc xu ly, bo len
        throw err;
      }
    } else {
      // cap nhat contact da co
      const resp = await requestWithRetry('put', `${CRM_URL}/contacts/${contact_id}`, payload);
      const crm_id = resp.data.id;
      console.log('>> cap nhat contact thanh cong', crm_id);
      return { sync_id, isError: false, crm_id, operation: 'updated', output: resp.data };
    }
  } catch (finalErr) {
    console.log('>> loi khi sync contact', finalErr.message);
    return { sync_id, isError: true, crm_id: null, operation: 'failed', output: finalErr.response?.data || finalErr.message };
  }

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
