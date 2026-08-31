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
  const { notification_id, webhook_url, payload } = job;
  let attempt = 0;
  const baseDelay = RETRY_DELAY_MS;
  while (attempt <= MAX_RETRIES) {
    try {
      const response = await axios.post(webhook_url, payload, {
        headers: { 'X-Notification-ID': notification_id },
        timeout: WEBHOOK_TIMEOUT_MS,
      });
      // thanh cong
      return { notification_id, isError: false, status: 'delivered', output: response.data };
    } catch (err) {
      attempt++;
      // kiem tra loi co tra ve status code hay khong
      if (err.response) {
        const statusCode = err.response.status;
        // loi client (4xx) tru 429 => tu choi ngay
        if (statusCode >= 400 && statusCode < 500 && statusCode !== 429) {
          return { notification_id, isError: true, status: 'rejected', output: err.response.data };
        }
        // loi 429 => retry voi delay tang dan (delay * attempt * 2)
        if (statusCode === 429) {
          if (attempt > MAX_RETRIES) break;
          const delayMs = baseDelay * attempt * 2;
          console.log(`>> loi 429, thu lai lan ${attempt} sau ${delayMs}ms`);
          await sleep(delayMs);
          continue;
        }
        // loi server (5xx) => retry
        if (attempt > MAX_RETRIES) break;
        const delayMs = baseDelay * attempt;
        console.log(`>> loi ${statusCode}, thu lai lan ${attempt} sau ${delayMs}ms`);
        await sleep(delayMs);
        continue;
      } else {
        // loi mang hoac timeout
        if (attempt > MAX_RETRIES) break;
        const delayMs = baseDelay * attempt;
        console.log(`>> loi mang hoac timeout, thu lai lan ${attempt} sau ${delayMs}ms`);
        await sleep(delayMs);
        continue;
      }
    }
  }
  // khi het lan thu lai
  return { notification_id, isError: true, status: 'failed', output: null };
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
