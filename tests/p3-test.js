jest.mock('axios', () => {
    return {
        post: jest.fn(),
        get: jest.fn(),
        put: jest.fn(),
        isAxiosError: (err) => !!(err && (err.isAxiosError || err.response))
    }
})

describe('P3 — fetchAndTransformData (Fetch + Transform + Save)', () => {
    let worker
    let axiosMock

    beforeEach(() => {
        process.env.NODE_ENV = 'test'
        jest.resetModules()
        axiosMock = require('axios')
        const workerPath = process.env.WORKER_PATH || '../tasks/p3/worker'
        worker = require(workerPath)
    })

    afterEach(() => {
        jest.clearAllMocks()
    })

    const makeJob = () => ({
        request_id: 'req1',
        source_url: 'https://api.external.com/data',
        transform_schema: { id: 'external_id', value: 'data_value', label: 'name' },
        storage_url: 'https://storage.internal.com/save'
    })

    test('KB1 Happy Path: Fetch thanh cong, transform dung schema, save thanh cong', async () => {
        axiosMock.get.mockResolvedValue({
            data: [
                { external_id: 1, data_value: 42, name: 'Alpha', extra_field: 'ignored' },
                { external_id: 2, data_value: 99, name: 'Beta', extra_field: 'ignored' }
            ]
        })
        axiosMock.post.mockResolvedValue({ status: 201 })

        const result = await worker.fetchAndTransformData(makeJob())
        expect(result.isError).toBe(false)
        expect(result.records_saved).toBe(2)
        expect(result.request_id).toBe('req1')
        // Kiem tra save duoc goi voi data da transform
        const savedPayload = axiosMock.post.mock.calls[0][1]
        expect(savedPayload[0]).not.toHaveProperty('extra_field')
        expect(savedPayload[0]).toHaveProperty('id', 1)
    })

    test('KB2 4xx Source: source_url tra 404, abort ngay, khong goi storage', async () => {
        axiosMock.get.mockRejectedValue({ response: { status: 404 } })

        const result = await worker.fetchAndTransformData(makeJob())
        expect(result.isError).toBe(true)
        expect(result.records_saved).toBe(0)
        expect(axiosMock.post).not.toHaveBeenCalled()
    })

    test('KB3 Fetch Retry: Lan 1 timeout, lan 2 network error, lan 3 thanh cong', async () => {
        axiosMock.get
            .mockRejectedValueOnce({ code: 'ECONNABORTED', message: 'timeout' })
            .mockRejectedValueOnce({ code: 'ECONNREFUSED', message: 'ECONNREFUSED' })
            .mockResolvedValueOnce({ data: [{ external_id: 3, data_value: 7, name: 'Gamma' }] })
        axiosMock.post.mockResolvedValue({ status: 201 })

        const result = await worker.fetchAndTransformData(makeJob())
        expect(axiosMock.get).toHaveBeenCalledTimes(3)
        expect(result.isError).toBe(false)
        expect(result.records_saved).toBe(1)
    })

    test('KB4 Storage Fail: Fetch OK nhung storage loi ca 2 lan', async () => {
        axiosMock.get.mockResolvedValue({ data: [{ external_id: 1, data_value: 1, name: 'X' }] })
        axiosMock.post.mockRejectedValue({ response: { status: 500 } })

        const result = await worker.fetchAndTransformData(makeJob())
        expect(result.isError).toBe(true)
        expect(result.records_saved).toBe(0)
        expect(typeof result.output).toBe('string')
    })

    test('KB5 Transform: Data 5 fields, schema map 3, chi giu 3 field', async () => {
        axiosMock.get.mockResolvedValue({
            data: [{
                external_id: 10, data_value: 55, name: 'Delta',
                unwanted_a: 'x', unwanted_b: 'y'
            }]
        })
        axiosMock.post.mockResolvedValue({ status: 201 })

        await worker.fetchAndTransformData(makeJob())
        const savedPayload = axiosMock.post.mock.calls[0][1]
        const keys = Object.keys(savedPayload[0])
        expect(keys.length).toBe(3)
        expect(keys).toEqual(expect.arrayContaining(['id', 'value', 'label']))
    })
})
