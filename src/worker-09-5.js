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
  const { sync_id, contact_id, email, name, phone, metadata } = job;
  const headers = { Authorization: `Bearer ${CRM_API_KEY}` };
  const timeout = CRM_TIMEOUT_MS;
  const data = { email, name, phone, ...metadata };

  const makeRequest = async (method, url, payload) => {
    return axios({ method, url, data: payload, headers, timeout });
  };

  let attempt = 0;
  while (attempt <= MAX_RETRIES) {
    try {
      if (!contact_id) {
        // tao moi lien he
        const resp = await makeRequest('post', `${CRM_URL}/contacts`, data);
        return { sync_id, isError: false, crm_id: resp.data.id, operation: 'created', output: resp.data };
      } else {
        // cap nhat lien he da co
        const resp = await makeRequest('put', `${CRM_URL}/contacts/${contact_id}`, data);
        return { sync_id, isError: false, crm_id: contact_id, operation: 'updated', output: resp.data };
      }
    } catch (err) {
      const status = err.response?.status;
      // loi mang hoac 5xx -> retry
      if (!status || (status >= 500 && status < 600)) {
        if (attempt < MAX_RETRIES) {
          console.log(`>> Loi ${status || 'network'}, thu lai lan ${attempt + 1}`);
          await sleep(RETRY_DELAY_MS);
          attempt++;
          continue;
        }
        return { sync_id, isError: true, crm_id: null, operation: 'failed', output: err.message };
      }

      // xu ly 409 khi tao moi
      if (!contact_id && status === 409) {
        try {
          const getResp = await axios.get(`${CRM_URL}/contacts`, { params: { email }, headers, timeout });
          const existing = Array.isArray(getResp.data) ? getResp.data.find(c => c.email === email) : null;
          if (existing) {
            return { sync_id, isError: false, crm_id: existing.id, operation: 'skipped', output: existing };
          } else {
            return { sync_id, isError: true, crm_id: null, operation: 'failed', output: 'Khong tim duoc lien he sau 409' };
          }
        } catch (e) {
          return { sync_id, isError: true, crm_id: null, operation: 'failed', output: e.message };
        }
      }

      // cac loi 4xx khac -> abort
      return { sync_id, isError: true, crm_id: null, operation: 'failed', output: err.message };
    }
  }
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
