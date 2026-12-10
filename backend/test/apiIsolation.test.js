const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const { after, before, beforeEach, test } = require('node:test');
const jwt = require('jsonwebtoken');

const TEST_USERS = [
    { id: 101, name: 'User A', token: null },
    { id: 202, name: 'User B', token: null }
];
const TEST_JWT_SECRET = crypto.randomBytes(32).toString('hex');
const originalJwtSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = TEST_JWT_SECRET;

const historyFixtures = [
    {
        id: 1101,
        upload_id: 1001,
        user_id: 101,
        domain_id: 901,
        website_url: 'https://alpha.example/one',
        page_title: 'Alpha one',
        visit_time: '2025-04-10 10:00:00',
        visit_count: 2,
        hostname: 'alpha.example',
        category_name: 'Technology'
    },
    {
        id: 1102,
        upload_id: 1001,
        user_id: 101,
        domain_id: 902,
        website_url: 'https://beta.example/two',
        page_title: 'Beta two',
        visit_time: '2025-04-11 11:00:00',
        visit_count: 1,
        hostname: 'beta.example',
        category_name: 'Education'
    },
    {
        id: 2201,
        upload_id: 2002,
        user_id: 202,
        domain_id: 903,
        website_url: 'https://private-b.example/one',
        page_title: 'Private B one',
        visit_time: '2025-04-10 12:00:00',
        visit_count: 3,
        hostname: 'private-b.example',
        category_name: 'Entertainment'
    },
    {
        id: 2202,
        upload_id: 2002,
        user_id: 202,
        domain_id: 903,
        website_url: 'https://private-b.example/two',
        page_title: 'Private B two',
        visit_time: '2025-04-11 13:00:00',
        visit_count: 4,
        hostname: 'private-b.example',
        category_name: 'Entertainment'
    }
];

const uploadFixtures = [
    {
        id: 1001,
        user_id: 101,
        file_name: 'user-a.csv',
        file_type: 'csv',
        upload_date: '2025-04-12T10:00:00.000Z',
        status: 'Completed',
        row_count: 2,
        visit_count: 3,
        duplicate_count: 0
    },
    {
        id: 2002,
        user_id: 202,
        file_name: 'user-b.csv',
        file_type: 'csv',
        upload_date: '2025-04-12T11:00:00.000Z',
        status: 'Completed',
        row_count: 2,
        visit_count: 7,
        duplicate_count: 0
    }
];

const categoryFixtures = [
    { id: 1, category_name: 'Technology' },
    { id: 2, category_name: 'Entertainment' },
    { id: 3, category_name: 'Education' },
    { id: 8, category_name: 'Other' }
];

function createFakeDatabase() {
    const calls = [];
    let state;

    function reset() {
        state = {
            history: historyFixtures.map((row) => ({ ...row })),
            uploads: uploadFixtures.map((row) => ({ ...row })),
            categories: categoryFixtures.map((row) => ({ ...row })),
            domains: new Map([
                ['alpha.example', 901],
                ['beta.example', 902],
                ['private-b.example', 903]
            ]),
            nextUploadId: 3001,
            nextHistoryId: 3001,
            nextDomainId: 9901,
            deletedUploadIds: []
        };
        calls.length = 0;
    }

    function record(sql, values, source) {
        const params = values || [];
        calls.push({
            sql: String(sql).replace(/\s+/g, ' ').trim(),
            values: [...params],
            source
        });
    }

    function ownerFrom(values) {
        const ownerId = Number(values[0]);
        assert.ok(
            TEST_USERS.some((user) => user.id === ownerId),
            `Query must bind a test JWT owner ID first; received ${String(values[0])}`
        );
        return ownerId;
    }

    function assertHistoryOwner(sql, values) {
        assert.match(
            sql,
            /\bbh\.user_id\s*=\s*\$1\b/i,
            'Every browser_history SELECT must bind ownership as bh.user_id = $1'
        );
        return ownerFrom(values);
    }

    function assertUploadOwner(sql, values) {
        assert.match(
            sql,
            /\b(?:uf\.)?user_id\s*=\s*\$1\b/i,
            'Every uploaded_files SELECT must bind ownership as user_id = $1'
        );
        return ownerFrom(values);
    }

    function filterHistory(sql, values, ownerId) {
        let rows = state.history.filter(
            (row) => Number(row.user_id) === ownerId
        );

        const startMatch = /\bbh\.visit_time\s*>=\s*\$(\d+)\s*::date/i.exec(sql);
        if (startMatch) {
            const startDate = String(values[Number(startMatch[1]) - 1]);
            rows = rows.filter((row) => row.visit_time.slice(0, 10) >= startDate);
        }

        const endMatch = /\bbh\.visit_time\s*<\s*\(\$(\d+)\s*::date/i.exec(sql);
        if (endMatch) {
            const endDate = String(values[Number(endMatch[1]) - 1]);
            rows = rows.filter((row) => row.visit_time.slice(0, 10) <= endDate);
        }

        const searchMatch = /\bbh\.website_url\s+ILIKE\s+\$(\d+)/i.exec(sql);
        if (searchMatch) {
            const search = String(values[Number(searchMatch[1]) - 1])
                .replace(/^%|%$/g, '')
                .toLowerCase();
            rows = rows.filter((row) =>
                row.website_url.toLowerCase().includes(search) ||
                (row.page_title || '').toLowerCase().includes(search) ||
                row.hostname.toLowerCase().includes(search)
            );
        }

        return rows;
    }

    function byVisitTimeDescending(rows) {
        return [...rows].sort((left, right) =>
            right.visit_time.localeCompare(left.visit_time) || right.id - left.id
        );
    }

    function result(rows) {
        return { rows, rowCount: rows.length };
    }

    function aggregateBy(rows, getKey) {
        const totals = new Map();
        for (const row of rows) {
            const key = getKey(row);
            totals.set(key, (totals.get(key) || 0) + Number(row.visit_count));
        }
        return totals;
    }

    function dateBucket(value, unit) {
        const date = new Date(`${value.slice(0, 10)}T00:00:00.000Z`);
        if (unit === 'month') {
            date.setUTCDate(1);
        } else if (unit === 'week') {
            const daysSinceMonday = (date.getUTCDay() + 6) % 7;
            date.setUTCDate(date.getUTCDate() - daysSinceMonday);
        }
        return date.toISOString().slice(0, 10);
    }

    function query(sql, values = []) {
        record(sql, values, 'pool.query');
        const normalizedSql = String(sql).replace(/\s+/g, ' ').trim();

        if (/FROM browser_history bh/i.test(normalizedSql)) {
            const ownerId = assertHistoryOwner(normalizedSql, values);
            const rows = filterHistory(normalizedSql, values, ownerId);

            if (/SELECT COUNT\(\*\)::int AS total\b/i.test(normalizedSql)) {
                return Promise.resolve(result([{ total: rows.length }]));
            }

            if (/date_trunc\(/i.test(normalizedSql)) {
                const unitMatch = /date_trunc\(\$(\d+)::text/i.exec(normalizedSql);
                assert.ok(unitMatch, 'Activity query must bind its period unit');
                const unit = values[Number(unitMatch[1]) - 1];
                assert.ok(['day', 'week', 'month'].includes(unit));
                const totals = aggregateBy(rows, (row) =>
                    dateBucket(row.visit_time, unit)
                );
                const buckets = [...totals.entries()]
                    .sort(([left], [right]) => left.localeCompare(right))
                    .map(([bucket, total_visits]) => ({ bucket, total_visits }));
                return Promise.resolve(result(buckets));
            }

            if (/EXTRACT\(HOUR FROM bh\.visit_time\)/i.test(normalizedSql)) {
                if (/d\.hostname AS website_url/i.test(normalizedSql)) {
                    const totals = new Map();
                    for (const row of rows) {
                        const activity_hour = Number(row.visit_time.slice(11, 13));
                        const key = `${activity_hour}|${row.hostname}`;
                        totals.set(key, (totals.get(key) || 0) + Number(row.visit_count));
                    }
                    return Promise.resolve(result(
                        [...totals.entries()]
                            .map(([key, total_visits]) => {
                                const [hour, website_url] = key.split('|');
                                return {
                                    activity_hour: Number(hour),
                                    website_url,
                                    total_visits
                                };
                            })
                            .sort((left, right) =>
                                left.activity_hour - right.activity_hour ||
                                right.total_visits - left.total_visits
                            )
                    ));
                }

                const totals = aggregateBy(rows, (row) =>
                    Number(row.visit_time.slice(11, 13))
                );
                return Promise.resolve(result(
                    [...totals.entries()]
                        .sort(([left], [right]) => left - right)
                        .map(([activity_hour, total_visits]) => ({
                            activity_hour,
                            total_visits
                        }))
                ));
            }

            if (/COUNT\(DISTINCT bh\.website_url\)/i.test(normalizedSql)) {
                const grouped = new Map();
                for (const row of rows) {
                    const existing = grouped.get(row.hostname) || {
                        hostname: row.hostname,
                        category_name: row.category_name || 'Uncategorized',
                        unique_urls: new Set(),
                        total_visits: 0
                    };
                    existing.unique_urls.add(row.website_url);
                    existing.total_visits += Number(row.visit_count);
                    grouped.set(row.hostname, existing);
                }
                return Promise.resolve(result(
                    [...grouped.values()]
                        .map((item) => ({
                            hostname: item.hostname,
                            category_name: item.category_name,
                            unique_urls: item.unique_urls.size,
                            total_visits: item.total_visits
                        }))
                        .sort((left, right) =>
                            right.total_visits - left.total_visits ||
                            left.hostname.localeCompare(right.hostname)
                        )
                ));
            }

            if (/COALESCE\(wc\.category_name/i.test(normalizedSql)) {
                const totals = aggregateBy(rows, (row) =>
                    row.category_name || 'Uncategorized'
                );
                return Promise.resolve(result(
                    [...totals.entries()]
                        .map(([category_name, total_visits]) => ({
                            category_name,
                            total_visits
                        }))
                        .sort((left, right) =>
                            right.total_visits - left.total_visits ||
                            left.category_name.localeCompare(right.category_name)
                        )
                ));
            }

            if (
                /u\.name AS uploader_name/i.test(normalizedSql) &&
                !/\bOFFSET\b/i.test(normalizedSql)
            ) {
                const requestedLimit = Number(values[1]);
                return Promise.resolve(result(
                    byVisitTimeDescending(rows)
                        .filter((row) => {
                            const upload = state.uploads.find(
                                (file) => Number(file.id) === Number(row.upload_id)
                            );
                            return upload && Number(upload.user_id) === ownerId;
                        })
                        .slice(0, requestedLimit)
                        .map((row) => {
                            const user = TEST_USERS.find(
                                (item) => item.id === ownerId
                            );
                            return {
                                id: row.id,
                                website_url: row.website_url,
                                page_title: row.page_title,
                                visit_time: row.visit_time,
                                visit_count: row.visit_count,
                                hostname: row.hostname,
                                uploader_name: user.name,
                                category_name: row.category_name || 'Uncategorized'
                            };
                        })
                ));
            }

            if (/COUNT\(DISTINCT bh\.domain_id\)/i.test(normalizedSql)) {
                return Promise.resolve(result([{
                    total_visits: rows.reduce(
                        (sum, row) => sum + Number(row.visit_count),
                        0
                    ),
                    unique_websites: new Set(
                        rows.map((row) => row.domain_id).filter(Boolean)
                    ).size
                }]));
            }

            if (/d\.hostname AS website_url/i.test(normalizedSql)) {
                const totals = aggregateBy(rows, (row) => row.hostname);
                const websites = [...totals.entries()]
                    .map(([website_url, total_visits]) => ({
                        website_url,
                        total_visits
                    }))
                    .sort((left, right) =>
                        right.total_visits - left.total_visits ||
                        left.website_url.localeCompare(right.website_url)
                    );
                return Promise.resolve(result(
                    /LIMIT 1\b/i.test(normalizedSql) ? websites.slice(0, 1) : websites
                ));
            }

            if (/LIMIT \$\d+ OFFSET \$\d+/i.test(normalizedSql)) {
                const ordered = byVisitTimeDescending(rows);
                const limitMatch = /LIMIT \$(\d+) OFFSET \$(\d+)/i.exec(normalizedSql);
                const limit = Number(values[Number(limitMatch[1]) - 1]);
                const offset = Number(values[Number(limitMatch[2]) - 1]);
                return Promise.resolve(result(
                    ordered.slice(offset, offset + limit).map((row) => {
                        const user = TEST_USERS.find((item) => item.id === ownerId);
                        return {
                            id: row.id,
                            website_url: row.website_url,
                            page_title: row.page_title,
                            visit_time: row.visit_time,
                            visit_count: row.visit_count,
                            hostname: row.hostname,
                            uploader_name: user.name,
                            category_name: row.category_name
                        };
                    })
                ));
            }

            throw new Error(`Unsupported browser_history SELECT in fake DB: ${normalizedSql}`);
        }

        if (/FROM uploaded_files\b/i.test(normalizedSql)) {
            const ownerId = assertUploadOwner(normalizedSql, values);
            const ownedUploads = state.uploads.filter(
                (file) => Number(file.user_id) === ownerId
            );

            if (/COUNT\(\*\)::int AS total_files/i.test(normalizedSql)) {
                return Promise.resolve(result([{ total_files: ownedUploads.length }]));
            }

            if (/FROM uploaded_files uf/i.test(normalizedSql)) {
                const user = TEST_USERS.find((item) => item.id === ownerId);
                return Promise.resolve(result(
                    [...ownedUploads]
                        .sort((left, right) =>
                            right.upload_date.localeCompare(left.upload_date)
                        )
                        .map((file) => ({
                            id: file.id,
                            file_name: file.file_name,
                            file_type: file.file_type,
                            upload_date: file.upload_date,
                            status: file.status,
                            row_count: file.row_count,
                            visit_count: file.visit_count,
                            duplicate_count: file.duplicate_count,
                            uploader_name: user.name,
                            can_delete: true
                        }))
                ));
            }
        }

        throw new Error(`Unsupported fake DB query: ${normalizedSql}`);
    }

    function connect() {
        const transaction = {
            lockedUpload: null
        };

        return Promise.resolve({
            async query(sql, values = []) {
                record(sql, values, 'client.query');
                const normalizedSql = String(sql).replace(/\s+/g, ' ').trim();

                if (/^(BEGIN|COMMIT|ROLLBACK)$/i.test(normalizedSql)) {
                    return result([]);
                }

                if (/^SELECT id, category_name FROM website_categories$/i.test(normalizedSql)) {
                    return result(state.categories.map((row) => ({ ...row })));
                }

                if (/^INSERT INTO uploaded_files\b/i.test(normalizedSql)) {
                    const ownerId = Number(values[0]);
                    assert.ok(TEST_USERS.some((user) => user.id === ownerId));
                    const file = {
                        id: state.nextUploadId++,
                        user_id: ownerId,
                        file_name: values[1],
                        file_type: values[2],
                        status: values[3],
                        upload_date: new Date().toISOString(),
                        row_count: 0,
                        visit_count: 0,
                        duplicate_count: 0
                    };
                    state.uploads.push(file);
                    return result([{ id: file.id }]);
                }

                if (/^INSERT INTO domains\b/i.test(normalizedSql)) {
                    const hostname = values[0];
                    if (!state.domains.has(hostname)) {
                        state.domains.set(hostname, state.nextDomainId++);
                    }
                    return result([{ id: state.domains.get(hostname) }]);
                }

                if (/^INSERT INTO browser_history\b/i.test(normalizedSql)) {
                    assert.match(
                        normalizedSql,
                        /ON CONFLICT \(user_id, website_url, visit_time\) DO NOTHING/i
                    );
                    assert.equal(values.length % 7, 0);

                    const insertedRows = [];
                    for (let offset = 0; offset < values.length; offset += 7) {
                        const [
                            uploadId,
                            ownerIdValue,
                            domainId,
                            websiteUrl,
                            pageTitle,
                            visitTime,
                            visitCount
                        ] = values.slice(offset, offset + 7);
                        const ownerId = Number(ownerIdValue);
                        assert.ok(TEST_USERS.some((user) => user.id === ownerId));

                        const upload = state.uploads.find(
                            (file) => Number(file.id) === Number(uploadId)
                        );
                        assert.ok(upload, 'History insert must reference a mock upload');
                        assert.equal(
                            Number(upload.user_id),
                            ownerId,
                            'History and upload owner parameters must match'
                        );

                        const duplicate = state.history.some((row) =>
                            Number(row.user_id) === ownerId &&
                            row.website_url === websiteUrl &&
                            row.visit_time === visitTime
                        );
                        if (duplicate) {
                            continue;
                        }

                        const hostname = new URL(websiteUrl).hostname
                            .toLowerCase()
                            .replace(/^www\./, '');
                        const row = {
                            id: state.nextHistoryId++,
                            upload_id: Number(uploadId),
                            user_id: ownerId,
                            domain_id: domainId,
                            website_url: websiteUrl,
                            page_title: pageTitle,
                            visit_time: visitTime,
                            visit_count: Number(visitCount),
                            hostname,
                            category_name: 'Other'
                        };
                        state.history.push(row);
                        insertedRows.push({ visit_count: row.visit_count });
                    }

                    return {
                        rows: insertedRows,
                        rowCount: insertedRows.length
                    };
                }

                if (/^UPDATE uploaded_files\b/i.test(normalizedSql)) {
                    const file = state.uploads.find(
                        (item) => Number(item.id) === Number(values[4])
                    );
                    assert.ok(file, 'Upload update must reference a mock upload');
                    file.row_count = Number(values[0]);
                    file.visit_count = Number(values[1]);
                    file.duplicate_count = Number(values[2]);
                    file.status = values[3];
                    return result([]);
                }

                if (/^SELECT id FROM uploaded_files\b/i.test(normalizedSql)) {
                    assert.match(
                        normalizedSql,
                        /WHERE id = \$1 AND user_id = \$2 FOR UPDATE/i
                    );
                    const file = state.uploads.find(
                        (item) =>
                            Number(item.id) === Number(values[0]) &&
                            Number(item.user_id) === Number(values[1])
                    );
                    transaction.lockedUpload = file || null;
                    return result(file ? [{ id: file.id }] : []);
                }

                if (/^DELETE FROM uploaded_files\b/i.test(normalizedSql)) {
                    assert.ok(
                        transaction.lockedUpload &&
                        Number(transaction.lockedUpload.id) === Number(values[0]),
                        'Upload deletion requires the same-user locked upload'
                    );
                    state.deletedUploadIds.push(Number(values[0]));
                    state.uploads = state.uploads.filter(
                        (file) => Number(file.id) !== Number(values[0])
                    );
                    state.history = state.history.filter(
                        (row) => Number(row.upload_id) !== Number(values[0])
                    );
                    return result([]);
                }

                throw new Error(`Unsupported fake DB client query: ${normalizedSql}`);
            },
            release() {}
        });
    }

    reset();

    return {
        calls,
        state: () => state,
        reset,
        query,
        connect
    };
}

const fakeDb = createFakeDatabase();
const dbModuleFilename = require.resolve('../config/db');
if (require.cache[dbModuleFilename]) {
    throw new Error(
        'Database module was already loaded; refusing to run API isolation tests.'
    );
}

const pgCacheEntries = Object.keys(require.cache).filter((filename) =>
    /node_modules[\\/]+pg(?:[\\/]|$)/i.test(filename)
);
if (pgCacheEntries.length > 0) {
    throw new Error(
        'The pg module was already loaded; refusing to run API isolation tests.'
    );
}

const originalModuleLoad = Module._load;
let interceptedDbImports = 0;
let pgLoadAttempted = false;
let app;

Module._load = function guardedModuleLoad(request, parent, isMain) {
    if (request === 'pg' || request.startsWith('pg/')) {
        pgLoadAttempted = true;
        throw new Error('Database safety tripwire: pg module loading is forbidden.');
    }

    if (parent && parent.filename && request.startsWith('.')) {
        const requestedPath = path.resolve(path.dirname(parent.filename), request)
            .replace(/\.js$/i, '');
        const targetPath = dbModuleFilename.replace(/\.js$/i, '');
        if (requestedPath === targetPath) {
            interceptedDbImports += 1;
            return fakeDb;
        }
    }

    return originalModuleLoad.call(this, request, parent, isMain);
};

try {
    app = require('../app');
} catch (error) {
    Module._load = originalModuleLoad;
    throw error;
}

if (pgLoadAttempted) {
    throw new Error('Database safety tripwire was triggered while loading the app.');
}
if (interceptedDbImports < 1) {
    throw new Error('Database module interception was not confirmed.');
}
if (Object.keys(require.cache).some((filename) =>
    /node_modules[\\/]+pg(?:[\\/]|$)/i.test(filename)
)) {
    throw new Error('The pg module entered the require cache; refusing to continue.');
}

for (const user of TEST_USERS) {
    user.token = jwt.sign(
        { id: user.id, email: `user-${user.id}@example.test` },
        TEST_JWT_SECRET,
        { expiresIn: '10m' }
    );
}

let server;
let baseUrl;
const initialHistoryLength = historyFixtures.length;

before(async () => {
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve, reject) => {
        server.once('listening', resolve);
        server.once('error', reject);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
    if (server) {
        await new Promise((resolve, reject) => {
            server.close((error) => error ? reject(error) : resolve());
        });
    }

    Module._load = originalModuleLoad;

    if (originalJwtSecret === undefined) {
        delete process.env.JWT_SECRET;
    } else {
        process.env.JWT_SECRET = originalJwtSecret;
    }
});

beforeEach(() => {
    fakeDb.reset();
});

function otherUser(user) {
    return TEST_USERS.find((candidate) => candidate.id !== user.id);
}

function userToken(user) {
    return `Bearer ${user.token}`;
}

async function requestApi(route, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (options.user) {
        headers.Authorization = userToken(options.user);
    } else if (options.token) {
        headers.Authorization = options.token;
    }

    return fetch(new URL(route, baseUrl), {
        method: options.method || 'GET',
        headers,
        body: options.body
    });
}

function assertHistoryCallsBelongTo(user, calls) {
    const historyCalls = calls.filter((call) =>
        /FROM browser_history bh/i.test(call.sql)
    );
    assert.ok(historyCalls.length > 0, 'Expected a browser_history query');

    for (const call of historyCalls) {
        assert.match(call.sql, /\bbh\.user_id\s*=\s*\$1\b/i);
        assert.equal(Number(call.values[0]), user.id);
    }
}

function assertUploadCallsBelongTo(user, calls) {
    const uploadCalls = calls.filter((call) =>
        /FROM uploaded_files\b/i.test(call.sql)
    );
    assert.ok(uploadCalls.length > 0, 'Expected an uploaded_files query');

    for (const call of uploadCalls) {
        assert.match(call.sql, /\b(?:uf\.)?user_id\s*=\s*\$1\b/i);
        assert.equal(Number(call.values[0]), user.id);
    }
}

test('all eight analytics endpoints isolate both authenticated users', async (t) => {
    const endpoints = [
        '/summary',
        '/categories',
        '/websites',
        '/domains',
        '/activity',
        '/hourly',
        '/hourly-websites',
        '/recent'
    ];

    for (const user of TEST_USERS) {
        const other = otherUser(user);
        for (const endpoint of endpoints) {
            await t.test(`${endpoint} is scoped to user ${user.id}`, async () => {
                fakeDb.reset();
                const query = endpoint === '/recent'
                    ? '?limit=1'
                    : endpoint === '/activity'
                        ? '?startDate=2025-04-10&endDate=2025-04-11&period=weekly'
                        : '?startDate=2025-04-10&endDate=2025-04-11';
                const start = fakeDb.calls.length;
                const response = await requestApi(
                    `/api/analytics${endpoint}${query}&userId=${other.id}`,
                    { user }
                );
                const body = await response.json();
                const calls = fakeDb.calls.slice(start);

                assert.equal(response.status, 200);
                assertHistoryCallsBelongTo(user, calls);
                assert.ok(
                    !JSON.stringify(body).includes(
                        user.id === 101 ? 'private-b.example' : 'alpha.example'
                    ),
                    'Response must not include the other user’s browsing data'
                );

                if (endpoint === '/summary') {
                    assertUploadCallsBelongTo(user, calls);
                    assert.equal(body.total_files, 1);
                }

                if (endpoint === '/activity') {
                    const activityCall = calls.find((call) =>
                        /date_trunc\(/i.test(call.sql)
                    );
                    assert.match(activityCall.sql, /bh\.visit_time >= \$2::date/i);
                    assert.match(activityCall.sql, /bh\.visit_time < \(\$3::date/i);
                    assert.match(activityCall.sql, /date_trunc\(\$4::text/i);
                    assert.deepEqual(activityCall.values, [
                        user.id,
                        '2025-04-10',
                        '2025-04-11',
                        'week'
                    ]);
                }

                if (endpoint === '/recent') {
                    const recentCall = calls.find((call) =>
                        /u\.name AS uploader_name/i.test(call.sql)
                    );
                    assert.match(recentCall.sql, /bh\.user_id = \$1/i);
                    assert.match(recentCall.sql, /uf\.user_id = \$1/i);
                    assert.match(recentCall.sql, /LIMIT \$2/i);
                    assert.deepEqual(recentCall.values, [user.id, 1]);
                }
            });
        }
    }
});

test('history count, search, dates and pagination use only the JWT owner', async () => {
    for (const user of TEST_USERS) {
        fakeDb.reset();
        const other = otherUser(user);
        const start = fakeDb.calls.length;
        const response = await requestApi(
            `/api/history?userId=${other.id}&search=example&startDate=2025-04-10&endDate=2025-04-11&page=2&limit=1`,
            { user }
        );
        const body = await response.json();
        const calls = fakeDb.calls.slice(start);

        assert.equal(response.status, 200);
        assert.equal(body.pagination.total, 2);
        assert.equal(body.pagination.page, 2);
        assert.equal(body.pagination.limit, 1);
        assert.equal(body.pagination.totalPages, 2);
        assert.equal(body.records.length, 1);
        assert.ok(body.records.every((record) =>
            user.id === 101
                ? record.website_url.includes('alpha.example') ||
                  record.website_url.includes('beta.example')
                : record.website_url.includes('private-b.example')
        ));

        const countCall = calls.find((call) =>
            /SELECT COUNT\(\*\)::int AS total/i.test(call.sql)
        );
        const recordsCall = calls.find((call) =>
            /LIMIT \$\d+ OFFSET \$\d+/i.test(call.sql)
        );
        assert.ok(countCall);
        assert.ok(recordsCall);
        assertHistoryCallsBelongTo(user, calls);
        assert.deepEqual(countCall.values, [
            user.id,
            '2025-04-10',
            '2025-04-11',
            '%example%'
        ]);
        assert.deepEqual(recordsCall.values, [
            user.id,
            '2025-04-10',
            '2025-04-11',
            '%example%',
            1,
            1
        ]);
    }
});

test('upload listing returns only the authenticated user’s files', async () => {
    for (const user of TEST_USERS) {
        fakeDb.reset();
        const other = otherUser(user);
        const response = await requestApi(
            `/api/history/uploads?userId=${other.id}`,
            { user }
        );
        const body = await response.json();

        assert.equal(response.status, 200);
        assert.equal(body.length, 1);
        assert.equal(body[0].user_id, undefined);
        assert.equal(
            body[0].file_name,
            user.id === 101 ? 'user-a.csv' : 'user-b.csv'
        );
        assertUploadCallsBelongTo(user, fakeDb.calls);
    }
});

test('cross-user upload deletion is rejected without deleting data', async () => {
    const userA = TEST_USERS[0];
    const uploadOwnedByB = fakeDb.state().uploads.find(
        (file) => Number(file.user_id) === TEST_USERS[1].id
    );

    const response = await requestApi(
        `/api/history/uploads/${uploadOwnedByB.id}?userId=${TEST_USERS[1].id}`,
        {
            user: userA,
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userId: TEST_USERS[1].id })
        }
    );
    const body = await response.json();

    assert.equal(response.status, 404);
    assert.equal(body.message, 'Uploaded file not found');
    assert.deepEqual(fakeDb.state().deletedUploadIds, []);
    assert.ok(
        fakeDb.state().uploads.some(
            (file) => Number(file.id) === Number(uploadOwnedByB.id)
        )
    );

    const ownershipCheck = fakeDb.calls.find((call) =>
        /SELECT id FROM uploaded_files/i.test(call.sql)
    );
    assert.deepEqual(ownershipCheck.values, [uploadOwnedByB.id, userA.id]);
    assert.equal(
        fakeDb.calls.some((call) => /^DELETE FROM uploaded_files/i.test(call.sql)),
        false
    );
});

test('duplicate upload behavior is isolated by authenticated user ID', async () => {
    const csv = [
        'URL,Title,Visit Time',
        'https://same.example/path,Same page,2025-06-01 09:00:00'
    ].join('\n');

    async function uploadAs(user) {
        const form = new FormData();
        form.append('userId', String(otherUser(user).id));
        form.append(
            'file',
            new Blob([csv], { type: 'text/csv' }),
            'same-history.csv'
        );
        return requestApi('/api/history/upload', {
            user,
            method: 'POST',
            body: form
        });
    }

    const firstA = await uploadAs(TEST_USERS[0]);
    const firstABody = await firstA.json();
    assert.equal(firstA.status, 201);
    assert.equal(firstABody.imported_records, 1);
    assert.equal(firstABody.duplicates, 0);

    const repeatA = await uploadAs(TEST_USERS[0]);
    const repeatABody = await repeatA.json();
    assert.equal(repeatA.status, 201);
    assert.equal(repeatABody.imported_records, 0);
    assert.equal(repeatABody.duplicates, 1);

    const firstB = await uploadAs(TEST_USERS[1]);
    const firstBBody = await firstB.json();
    assert.equal(firstB.status, 201);
    assert.equal(firstBBody.imported_records, 1);
    assert.equal(firstBBody.duplicates, 0);

    const importedRows = fakeDb.state().history.filter((row) =>
        row.website_url === 'https://same.example/path'
    );
    assert.equal(importedRows.length, 2);
    assert.deepEqual(
        importedRows.map((row) => Number(row.user_id)).sort((left, right) => left - right),
        [101, 202]
    );

    const historyInserts = fakeDb.calls.filter((call) =>
        /^INSERT INTO browser_history\b/i.test(call.sql)
    );
    assert.equal(historyInserts.length, 3);
    for (const insert of historyInserts) {
        assert.match(
            insert.sql,
            /ON CONFLICT \(user_id, website_url, visit_time\) DO NOTHING/i
        );
        for (let offset = 0; offset < insert.values.length; offset += 7) {
            assert.ok([101, 202].includes(Number(insert.values[offset + 1])));
        }
    }
});

test('unauthenticated and invalid-token requests never query the fake database', async () => {
    const protectedRoutes = [
        '/api/history',
        '/api/history/uploads',
        '/api/history/uploads/2002',
        '/api/history/upload',
        '/api/analytics/summary',
        '/api/analytics/categories',
        '/api/analytics/websites',
        '/api/analytics/domains',
        '/api/analytics/activity',
        '/api/analytics/hourly',
        '/api/analytics/hourly-websites',
        '/api/analytics/recent'
    ];

    for (const route of protectedRoutes) {
        for (const token of [null, 'Bearer invalid-token']) {
            fakeDb.reset();
            const response = await requestApi(route, {
                method: route.endsWith('/upload') ? 'POST' :
                    route.includes('/uploads/2002') ? 'DELETE' : 'GET',
                token: token || undefined
            });
            assert.equal(response.status, 401, `${route} token=${Boolean(token)}`);
            assert.equal(fakeDb.calls.length, 0, `${route} must not query the database`);
        }
    }
});

test('frontend API callers do not include ownership IDs', () => {
    const frontendFiles = [
        '../../frontend/src/pages/Dashboard.jsx',
        '../../frontend/src/pages/Analytics.jsx',
        '../../frontend/src/pages/History.jsx',
        '../../frontend/src/pages/Upload.jsx',
        '../../frontend/src/services/analyticsService.js',
        '../../frontend/src/services/historyService.js'
    ];

    for (const relativePath of frontendFiles) {
        const filename = path.resolve(__dirname, relativePath);
        const source = fs.readFileSync(filename, 'utf8');
        assert.doesNotMatch(
            source,
            /\b(?:userId|user_id)\b/i,
            `${relativePath} must not supply a user ID for data ownership`
        );
    }
});

test('fake database interception is active and the pg tripwire remains clear', () => {
    assert.ok(interceptedDbImports > 0);
    assert.equal(pgLoadAttempted, false);
    assert.equal(require.cache[dbModuleFilename], undefined);
    assert.equal(fakeDb.state().history.length, initialHistoryLength);
    assert.equal(
        Object.keys(require.cache).some((filename) =>
            /node_modules[\\/]+pg(?:[\\/]|$)/i.test(filename)
        ),
        false
    );
});
