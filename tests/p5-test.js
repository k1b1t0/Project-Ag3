jest.mock('axios', () => {
    return {
        post: jest.fn(),
        get: jest.fn(),
        put: jest.fn(),
        isAxiosError: (err) => !!(err && (err.isAxiosError || err.response))
    }
})

describe('P5 — syncContactToCRM (CRM Upsert + Conflict)', () => {
    let worker
    let axiosMock

    beforeEach(() => {
        process.env.NODE_ENV = 'test'
        process.env.CRM_URL = 'https://crm.example.com'
        process.env.CRM_API_KEY = 'test-api-key'
        jest.resetModules()
        axiosMock = require('axios')
        const workerPath = process.env.WORKER_PATH || '../tasks/p5/worker'
        worker = require(workerPath)
    })

    afterEach(() => {
        jest.clearAllMocks()
    })

    const makeJob = (contact_id = null) => ({
        sync_id: 's1',
        contact_id,
        email: 'john@example.com',
        name: 'John Doe',
        phone: '0123456789',
        metadata: { source: 'web' }
    })

    test('KB1 Create Contact: contact_id null, POST thanh cong, tra ve created', async () => {
        axiosMock.post.mockResolvedValue({ data: { id: 'crm-001' } })

        const result = await worker.syncContactToCRM(makeJob(null))
        expect(result.operation).toBe('created')
        expect(result.isError).toBe(false)
        expect(result.crm_id).toBe('crm-001')
        expect(result.sync_id).toBe('s1')
    })

    test('KB2 Update Contact: contact_id co gia tri, PUT thanh cong, tra ve updated', async () => {
        axiosMock.put.mockResolvedValue({ data: { id: 'crm-abc' } })

        const result = await worker.syncContactToCRM(makeJob('crm-abc'))
        expect(result.operation).toBe('updated')
        expect(result.isError).toBe(false)
        expect(result.crm_id).toBe('crm-abc')
    })

    test('KB3 Conflict 409: POST tra 409, GET tim duoc contact cu, tra ve skipped', async () => {
        axiosMock.post.mockRejectedValue({ response: { status: 409 } })
        axiosMock.get.mockResolvedValue({ data: { id: 'crm-existing', email: 'john@example.com' } })

        const result = await worker.syncContactToCRM(makeJob(null))
        expect(result.operation).toBe('skipped')
        expect(result.isError).toBe(false)
        expect(result.crm_id).toBeDefined()
    })

    test('KB4 4xx Auth Error: POST tra 401, abort ngay, tra ve failed', async () => {
        axiosMock.post.mockRejectedValue({ response: { status: 401 } })

        const result = await worker.syncContactToCRM(makeJob(null))
        expect(axiosMock.post).toHaveBeenCalledTimes(1)
        expect(result.isError).toBe(true)
        expect(result.operation).toBe('failed')
    })

    test('KB5 Network Recovery: PUT lan 1 loi 503, lan 2 thanh cong', async () => {
        axiosMock.put
            .mockRejectedValueOnce({ response: { status: 503 } })
            .mockResolvedValueOnce({ data: { id: 'crm-abc' } })

        const result = await worker.syncContactToCRM(makeJob('crm-abc'))
        expect(axiosMock.put).toHaveBeenCalledTimes(2)
        expect(result.operation).toBe('updated')
        expect(result.isError).toBe(false)
    })
})
