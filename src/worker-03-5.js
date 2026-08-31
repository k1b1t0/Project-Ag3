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
    const headers = {
      Authorization: `Bearer ${CRM_API_KEY}`,
      'Content-Type': 'application/json',
    };
    const data = {
      email: job.email,
      name: job.name,
      phone: job.phone,
      metadata: job.metadata,
    };
    const isCreate = !job.contact_id;
    const method = isCreate ? 'post' : 'put';
    const url = isCreate ? `${CRM_URL}/contacts` : `${CRM_URL}/contacts/${job.contact_id}`;
    let attempt = 0;
    while (attempt <= MAX_RETRIES) {
      try {
        const response = await axios({
          method,
          url,
          headers,
          data,
          timeout: CRM_TIMEOUT_MS,
        });
        const crmId = response.data.id || job.contact_id || null;
        return {
          sync_id: job.sync_id,
          isError: false,
          crm_id: crmId,
          operation: isCreate ? 'created' : 'updated',
          output: response.data,
        };
      } catch (error) {
        const status = error.response ? error.response.status : null;
        // Xu ly loi 409 khi tao moi
        if (isCreate && status === 409) {
          // Tim contact cu bang email
          try {
            const findResp = await axios.get(`${CRM_URL}/contacts`, {
              params: { email: job.email },
              headers,
              timeout: CRM_TIMEOUT_MS,
            });
            if (findResp.data && findResp.data.length > 0) {
              const existing = findResp.data[0];
              return {
                sync_id: job.sync_id,
                isError: false,
                crm_id: existing.id,
                operation: 'skipped',
                output: existing,
              };
            }
          } catch (findErr) {
            // Neu tim khong duoc hoac loi khac, tra ve failed
            return {
              sync_id: job.sync_id,
              isError: true,
              crm_id: null,
              operation: 'failed',
              output: findErr.message,
            };
          }
        }
        // Neu la loi 4xx khac, dung lai ngay
        if (status && status >= 400 && status < 500 && status !== 409) {
          return {
            sync_id: job.sync_id,
            isError: true,
            crm_id: null,
            operation: 'failed',
            output: error.message,
          };
        }
        // Neu la loi 5xx hoac loi mang, retry neu chua qua MAX_RETRIES
        if (attempt < MAX_RETRIES) {
          attempt++;
          const delay = RETRY_DELAY_MS * attempt;
          console.log(`>> Retry ${attempt}/${MAX_RETRIES} sau ${delay}ms`);
          await sleep(delay);
          continue;
        }
        // Vuot qua so lan retry, tra ve failed
        return {
          sync_id: job.sync_id,
          isError: true,
          crm_id: null,
          operation: 'failed',
          output: error.message,
        };
      }
    }
    // Should not reach here
    return {
      sync_id: job.sync_id,
      isError: true,
      crm_id: null,
      operation: 'failed',
      output: 'Unknown error',
    };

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
