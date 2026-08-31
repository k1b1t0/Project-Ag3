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

    // Thuc hien dong bo lien he voi CRM
    const isCreate = !job.contact_id;
    const endpoint = isCreate ? `${CRM_URL}/contacts` : `${CRM_URL}/contacts/${job.contact_id}`;
    const method = isCreate ? 'post' : 'put';
    const payload = {
      email: job.email,
      name: job.name,
      phone: job.phone,
      metadata: job.metadata
    };
    const headers = { Authorization: `Bearer ${CRM_API_KEY}` };

    // ham goi API voi retry
    const requestWithRetry = async (attempt = 0) => {
      try {
        const response = await axios({
          method,
          url: endpoint,
          data: payload,
          headers,
          timeout: CRM_TIMEOUT_MS
        });
        return response;
      } catch (err) {
        const status = err.response ? err.response.status : null;
        // Neu co loi mang hoac 5xx, thu lai
        if (!err.response || (status >= 500 && status < 600)) {
          if (attempt < MAX_RETRIES) {
            await sleep(RETRY_DELAY_MS);
            return requestWithRetry(attempt + 1);
          }
        }
        // Neu 409 trong truong tao moi, xu ly rieng
        if (isCreate && status === 409) {
          // Tim lien he cu bang email
          try {
            const searchResp = await axios.get(`${CRM_URL}/contacts`, {
              params: { email: job.email },
              headers,
              timeout: CRM_TIMEOUT_MS
            });
            if (Array.isArray(searchResp.data) && searchResp.data.length > 0) {
              const existing = searchResp.data[0];
              return { __conflict: true, existing };
            }
          } catch (searchErr) {
            // Neu tim khong duoc hoac loi, tra ve failed
          }
        }
        // Khi khong retry duoc, nop len loi
        throw err;
      }
    };

    try {
      const resp = await requestWithRetry();
      // Kiem tra ket qua tu requestWithRetry
      if (resp && resp.__conflict) {
        // Da ton tai contact, bo qua
        return {
          sync_id: job.sync_id,
          isError: false,
          crm_id: resp.existing.id || null,
          operation: 'skipped',
          output: resp.existing
        };
      }
      const crmId = resp.data.id || null;
      const operation = isCreate ? 'created' : 'updated';
      return {
        sync_id: job.sync_id,
        isError: false,
        crm_id: crmId,
        operation,
        output: resp.data
      };
    } catch (err) {
      const status = err.response ? err.response.status : null;
      // 4xx khac 409
      if (status && status >= 400 && status < 500 && status !== 409) {
        return {
          sync_id: job.sync_id,
          isError: true,
          crm_id: null,
          operation: 'failed',
          output: err.message
        };
      }
      // Loi 409 khi tao moi va khong tim duoc contact cu
      if (isCreate && status === 409) {
        return {
          sync_id: job.sync_id,
          isError: true,
          crm_id: null,
          operation: 'failed',
          output: 'Contact conflict and not found'
        };
      }
      // Loi khac (5xx, network)
      return {
        sync_id: job.sync_id,
        isError: true,
        crm_id: null,
        operation: 'failed',
        output: err.message
      };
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
