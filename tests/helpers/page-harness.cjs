'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..', '..');

function setPath(target, key, value) {
  const parts = key.replace(/\[(\d+)\]/g, '.$1').split('.');
  let current = target;
  for (let index = 0; index < parts.length - 1; index++) {
    if (current[parts[index]] === undefined) current[parts[index]] = {};
    current = current[parts[index]];
  }
  current[parts[parts.length - 1]] = value;
}

function createWx(overrides = {}) {
  const logs = { toasts: [], modals: [], navigation: [] };
  const wxStorage = new Map();
  const wx = {
    showToast(options) { logs.toasts.push(options); },
    showModal(options) { logs.modals.push(options); },
    showLoading() {},
    hideLoading() {},
    setClipboardData() {},
    setNavigationBarTitle() {},
    navigateTo(options) { logs.navigation.push(options.url); },
    navigateBack() {},
    switchTab(options) { logs.navigation.push(options.url); },
    reLaunch(options) { logs.navigation.push(options.url); },
    stopPullDownRefresh() {},
    getStorageSync(key) { return wxStorage.get(key); },
    setStorageSync(key, value) { wxStorage.set(key, value); },
    removeStorageSync(key) { wxStorage.delete(key); },
    cloud: { callFunction() { throw new Error('unexpected direct cloud call'); } },
    ...overrides
  };
  return { wx, logs };
}

function loadPage(relativePage, mocks = {}) {
  const file = path.join(root, 'miniprogram', relativePage);
  const moduleOverrides = mocks.modules || {};
  const { wx, logs } = createWx(mocks.wx || {});
  let definition = null;
  const module = { exports: {} };
  const localRequire = (request) => {
    if (Object.prototype.hasOwnProperty.call(moduleOverrides, request)) return moduleOverrides[request];
    const resolved = request.startsWith('.')
      ? path.resolve(path.dirname(file), request)
      : request;
    if (request.startsWith('./') || request.startsWith('../')) return require(resolved);
    return require(request);
  };
  const sandbox = {
    Page(definitionValue) { definition = definitionValue; },
    App() {},
    Component() {},
    getApp: mocks.getApp || (() => ({ globalData: {}, isFavorite: () => false, addFavorite() {}, removeFavorite() {} })),
    wx,
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    require: localRequire,
    module,
    exports: module.exports
  };
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), sandbox, { filename: file });
  if (!definition) throw new Error(`Page() was not called by ${relativePage}`);
  const instance = { ...definition, data: JSON.parse(JSON.stringify(definition.data || {})) };
  instance.setData = function setData(patch, callback) {
    for (const [key, value] of Object.entries(patch)) setPath(this.data, key, value);
    if (typeof callback === 'function') callback();
  };
  instance.__wx = wx;
  instance.__logs = logs;
  return instance;
}

function flush() {
  return new Promise((resolve) => setImmediate(resolve));
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

module.exports = { root, loadPage, flush, deferred };
