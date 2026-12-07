const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('./openpay-invoice-sample/node_modules/typescript');

function executeSample(sample, env) {
  const source = fs.readFileSync(path.join(__dirname, sample, 'src/index.ts'), 'utf8');
  const calls = [];
  let config;
  class Configuration {
    constructor(value) {
      config = value;
    }
  }
  class Client {
    constructor() {
      this.productsApi = {
        createProduct: async () => {
          calls.push('createProduct');
          throw new Error('Stopped before network access');
        },
      };
    }
  }
  const mocks = {
    '@getopenpay/client': { Configuration },
    '@getopenpay/client/client': Client,
    axios: {
      post: async (url, data, options) => {
        calls.push({ url, data, options });
        return { data: { id: 'example-id' } };
      },
    },
  };
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true },
  }).outputText;
  vm.runInNewContext(compiled, {
    exports: {},
    process: { env },
    require: (name) => {
      assert.ok(Object.hasOwn(mocks, name), `Unexpected import: ${name}`);
      return mocks[name];
    },
    console: { log() {}, error() {} },
  });
  return { calls, config, source };
}

for (const sample of ['openpay-invoice-sample', 'openpay-restapi-invoice-sample']) {
  test(`${sample} requires an explicit secret`, () => {
    assert.throws(() => executeSample(sample, {}), /Set OPENPAY_SECRET_TOKEN/);
  });

  test(`${sample} requires an explicit customer`, () => {
    assert.throws(
      () => executeSample(sample, { OPENPAY_SECRET_TOKEN: 'example-secret' }),
      /Set OPENPAY_CUSTOMER_ID/,
    );
  });

  test(`${sample} uses configured credentials and defaults to staging`, async () => {
    const result = executeSample(sample, {
      OPENPAY_SECRET_TOKEN: 'example-secret',
      OPENPAY_CUSTOMER_ID: 'example-customer',
    });
    await new Promise(setImmediate);
    assert.doesNotMatch(result.source, /(?:st|sk)_(?:prod|stg)_[A-Za-z0-9_-]+/);
    if (result.config) {
      assert.equal(result.config.accessToken, 'example-secret');
      assert.equal(result.config.basePath, 'https://connto.openpaystaging.com');
    } else {
      assert.equal(result.calls.length, 3);
      assert.equal(result.calls[0].url, 'https://connto.openpaystaging.com/products/');
      assert.equal(result.calls[0].options.headers.Authorization, 'Bearer example-secret');
      assert.equal(result.calls[2].data.customer_id, 'example-customer');
    }
  });

  test(`${sample} supports an explicitly selected API environment`, async () => {
    const result = executeSample(sample, {
      OPENPAY_SECRET_TOKEN: 'example-secret',
      OPENPAY_CUSTOMER_ID: 'example-customer',
      OPENPAY_BASE_URL: 'https://api.example.com',
    });
    await new Promise(setImmediate);
    if (result.config) {
      assert.equal(result.config.basePath, 'https://api.example.com');
    } else {
      assert.equal(result.calls[0].url, 'https://api.example.com/products/');
    }
  });
}
