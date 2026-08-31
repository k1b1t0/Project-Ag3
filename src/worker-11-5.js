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

    // Thuc hien sync contact tu CRM
    const isCreate = !job.contact_id;
    const url = isCreate
      ? `${CRM_URL}/contacts`
      : `${CRM_URL}/contacts/${job.contact_id}`;
    const method = isCreate ? 'post' : 'put';

    const payload = {
      email: job.email,
      name: job.name,
      phone: job.phone,
      metadata: job.metadata,
    };

    let attempt = 0;
    while (true) {
      try {
        const response = await axios({
          method,
          url,
          data: payload,
          headers: {
            Authorization: `Bearer ${CRM_API_KEY}`,
            'Content-Type': 'application/json',
          },
          timeout: CRM_TIMEOUT_MS,
        });

        return {
          sync_id: job.sync_id,
          isError: false,
          crm_id: response.data.id,
          operation: isCreate ? 'created' : 'updated',
          output: response.data,
        };
      } catch (err) {
        const status = err.response?.status;
        // Neu loi 409 khi tao moi, tim contact cu bang email
        if (isCreate && status === 409) {
          try {
            const getResp = await axios.get(`${CRM_URL}/contacts`, {
              params: { email: job.email },
              headers: { Authorization: `Bearer ${CRM_API_KEY}` },
              timeout: CRM_TIMEOUT_MS,
            });
            if (Array.isArray(getResp.data) && getResp.data.length > 0) {
              const existing = getResp.data[0];
              return {
                sync_id: job.sync_id,
                isError: false,
                crm_id: existing.id,
                operation: 'skipped',
                output: existing,
              };
            }
            // Khong tim thay contact
            return {
              sync_id: job.sync_id,
              isError: true,
              crm_id: null,
              operation: 'failed',
              output: `Contact with email ${job.email} not found after 409`,
            };
          } catch (e) {
            return {
              sync_id: job.sync_id,
              isError: true,
              crm_id: null,
              operation: 'failed',
              output: `Error fetching existing contact: ${e.message}`,
            };
          }
        }

        // Loi 4xx khac => abort ngay
        if (status && status >= 400 && status < 500) {
          return {
            sync_id: job.sync_id,
            isError: true,
            crm_id: null,
            operation: 'failed',
            output: `Client error ${status}: ${err.message}`,
          };
        }

        // Retry cho 5xx hoac loi mang
        attempt++;
        if (attempt > MAX_RETRIES) {
          return {
            sync_id: job.sync_id,
            isError: true,
            crm_id: null,
            operation: 'failed',
            output: `Retry limit exceeded: ${err.message}`,
          };
        }
        console.log(`>> Tu lai lan ${attempt} sau ${RETRY_DELAY_MS}ms`);
        await sleep(RETRY_DELAY_MS);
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
