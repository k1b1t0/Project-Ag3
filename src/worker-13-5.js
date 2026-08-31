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

    // Thuc hien sync contact den CRM
    // Dong bo viec gui request voi timeout va retry neu loi 5xx hoac network
    const { sync_id, contact_id, email, name, phone, metadata } = job;
    const headers = { Authorization: `Bearer ${CRM_API_KEY}` };
    const payload = { email, name, phone, metadata };
    const method = contact_id ? 'put' : 'post';
    const url = contact_id ? `${CRM_URL}/contacts/${contact_id}` : `${CRM_URL}/contacts`;
    let attempt = 0;
    while (attempt < MAX_RETRIES) {
      try {
        const response = await axios({ method, url, data: payload, headers, timeout: CRM_TIMEOUT_MS });
        // Thanh cong
        const crmId = response.data.id || response.data.crm_id || null;
        const operation = contact_id ? 'updated' : 'created';
        return { sync_id, isError: false, crm_id: crmId, operation, output: response.data };
      } catch (err) {
        const status = err.response ? err.response.status : null;
        // Xu ly loi 409 khi tao moi
        if (!contact_id && status === 409) {
          // Tim contact cu bang email
          try {
            const getResp = await axios.get(`${CRM_URL}/contacts`, { params: { email }, headers, timeout: CRM_TIMEOUT_MS });
            if (Array.isArray(getResp.data) && getResp.data.length > 0) {
              const existing = getResp.data[0];
              const crmId = existing.id || existing.crm_id || null;
              return { sync_id, isError: false, crm_id: crmId, operation: 'skipped', output: existing };
            } else {
              return { sync_id, isError: true, crm_id: null, operation: 'failed', output: 'Contact not found after 409' };
            }
          } catch (getErr) {
            return { sync_id, isError: true, crm_id: null, operation: 'failed', output: getErr.message };
          }
        }
        // Loi 5xx hoac network, cho retry
        if (!status || (status >= 500 && status < 600)) {
          if (attempt < MAX_RETRIES) {
            attempt++;
            console.log(`>>> Loi ${status || 'network'}, thu lai lan ${attempt}`);
            await sleep(RETRY_DELAY_MS);
            continue;
          }
        }
        // Loi 4xx khac, khong retry
        const output = err.response ? err.response.data : err.message;
        return { sync_id, isError: true, crm_id: null, operation: 'failed', output };
      }
    }
    // Sau khi het lan retry, tra ve loi
    return { sync_id, isError: true, crm_id: null, operation: 'failed', output: 'Max retries exceeded' };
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
