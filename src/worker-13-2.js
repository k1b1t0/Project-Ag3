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
  while (attempt < MAX_RETRIES) {
    attempt++;
    try {
      const response = await axios.post(webhook_url, payload, {
        timeout: WEBHOOK_TIMEOUT_MS,
        headers: {
          'X-Notification-ID': notification_id,
        },
      });
      // Neu tra ve thanh cong (2xx)
      return {
        notification_id,
        isError: false,
        status: 'delivered',
        output: response.data,
      };
    } catch (error) {
      // Xu ly loi
      const isAxiosError = !!error.isAxiosError;
      const response = isAxiosError ? error.response : null;
      const statusCode = response ? response.status : null;
      // Loi 4xx (khong phai 429) => reject ngay
      if (statusCode && statusCode >= 400 && statusCode < 500 && statusCode !== 429) {
        return {
          notification_id,
          isError: true,
          status: 'rejected',
          output: response ? response.data : error.message,
        };
      }
      // Loi 429 => retry voi delay gap doi
      if (statusCode === 429) {
        if (attempt < MAX_RETRIES) {
          const delay = RETRY_DELAY_MS * attempt * 2;
          await sleep(delay);
          continue;
        }
        return {
          notification_id,
          isError: true,
          status: 'failed',
          output: response ? response.data : error.message,
        };
      }
      // Loi 5xx hoac timeout / network => retry binh thuong
      if (attempt < MAX_RETRIES) {
        const delay = RETRY_DELAY_MS * attempt;
        await sleep(delay);
        continue;
      }
      // Da het luot retry
      return {
        notification_id,
        isError: true,
        status: 'failed',
        output: response ? response.data : error.message,
      };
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
