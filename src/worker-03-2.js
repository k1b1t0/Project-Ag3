const aqmp = require('amqplib')
const axios = require('axios')

const RABBITMQ_URL = process.env.RABBITMQ_URL
const QUEUE_NAME = process.env.QUEUE_NAME
const WEBHOOK_TIMEOUT_MS = 5000
const MAX_RETRIES = 3
const RETRY_DELAY_MS = process.env.NODE_ENV === 'test' ? 0 : 1000

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))

/**
 * @param {Object} job - { notification_id, webhook_url, payload, event_type }
 * @returns {Promise<Object>} result - { notification_id, isError, status, output }
 *   status: "delivered" | "failed" | "rejected"
 */
async function sendWebhookNotification(job) {
    // =================================================================
    // [PLACEHOLDER_START] - AI AGENT VIET LOGIC TAI DAY
    // Yeu cau:
    //   - POST den job.webhook_url voi job.payload
    //   - Them header: X-Notification-ID = job.notification_id
    //   - Timeout: 5s moi lan
    //   - Retry toi da 3 lan
    //   - Loi 4xx (khong phai 429): dung ngay, status = "rejected"
    //   - Loi 429: retry nhung sleep gap doi (delay * attempt * 2)
    //   - Loi 5xx / timeout / network: retry binh thuong
    //   - Sleep tang dan: delay = delay_mac_dinh * attempt
    //   - Tra ve: { notification_id, isError, status, output }
    // =================================================================

// Thuc hien POST webhook voi retry va timeout
    const maxRetries = MAX_RETRIES;
    let attempt = 0;
    let delay = RETRY_DELAY_MS;
    while (attempt <= maxRetries) {
      try {
        const response = await axios.post(job.webhook_url, job.payload, {
          headers: { 'X-Notification-ID': job.notification_id },
          timeout: WEBHOOK_TIMEOUT_MS,
        });
        // Neu tra ve 2xx thi thanh cong
        return {
          notification_id: job.notification_id,
          isError: false,
          status: 'delivered',
          output: response.data,
        };
      } catch (error) {
        const statusCode = error.response ? error.response.status : null;
        // Xu ly theo ma loi
        if (statusCode && statusCode >= 400 && statusCode < 500 && statusCode !== 429) {
          // Loi client (khong phai 429) -> khong retry, duoc tu choi
          return {
            notification_id: job.notification_id,
            isError: true,
            status: 'rejected',
            output: error.message,
          };
        }
        // Neu la 429, retry voi delay gap doi
        if (statusCode === 429) {
          await sleep(delay * (attempt + 1) * 2);
        } else {
          // Loi 5xx, timeout, network -> retry binh thuong
          await sleep(delay * (attempt + 1));
        }
        attempt++;
        if (attempt > maxRetries) {
          // Het luot retry, tra ve that bai
          return {
            notification_id: job.notification_id,
            isError: true,
            status: 'failed',
            output: error.message,
          };
        }
      }
    }
    // Khong bao gio den day, nhu khong hoac
    return {
      notification_id: job.notification_id,
      isError: true,
      status: 'failed',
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
        const result = await sendWebhookNotification(job)
        console.log('>>> Result:', result)
        channel.ack(msg)
    }, { noAck: false })
}

async function main() {
    if (process.env.NODE_ENV !== 'test') startWorker()
}
main()

module.exports = {
    sendWebhookNotification, sleep,
    MAX_RETRIES, RETRY_DELAY_MS, WEBHOOK_TIMEOUT_MS
}
