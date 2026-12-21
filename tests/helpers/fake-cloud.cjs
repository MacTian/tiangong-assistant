'use strict';

let autoId = 0;

function matches(record, condition) {
  return Object.entries(condition || {}).every(([key, value]) => record[key] === value);
}

class MemoryDoc {
  constructor(store, id) {
    this.store = store;
    this.id = id;
  }
  async get() {
    return { data: this.store.has(this.id) ? { ...this.store.get(this.id), _id: this.id } : null };
  }
  async set({ data }) {
    this.store.set(this.id, { ...data, _id: this.id });
    return { _id: this.id };
  }
  async update({ data }) {
    if (!this.store.has(this.id)) throw new Error(`document not found: ${this.id}`);
    this.store.set(this.id, { ...this.store.get(this.id), ...data, _id: this.id });
    return { stats: { updated: 1 } };
  }
  async remove() {
    this.store.delete(this.id);
    return { stats: { removed: 1 } };
  }
}

class MemoryQuery {
  constructor(store, condition) {
    this.store = store;
    this.condition = condition || {};
    this.fields = null;
    this.offset = 0;
    this.max = Infinity;
    this.order = null;
  }
  where(condition) {
    this.condition = condition || {};
    return this;
  }
  field(fields) {
    this.fields = fields;
    return this;
  }
  orderBy(field, direction) {
    this.order = { field, direction };
    return this;
  }
  skip(offset) {
    this.offset = offset;
    return this;
  }
  limit(max) {
    this.max = max;
    return this;
  }
  async get() {
    let rows = [...this.store.entries()]
      .map(([id, record]) => ({ ...record, _id: record._id || id }))
      .filter((record) => matches(record, this.condition));
    if (this.order) {
      const { field, direction } = this.order;
      rows.sort((a, b) => {
        const left = a[field] instanceof Date ? a[field].getTime() : a[field];
        const right = b[field] instanceof Date ? b[field].getTime() : b[field];
        if (left === right) return 0;
        const cmp = left > right ? 1 : -1;
        return direction === 'desc' ? -cmp : cmp;
      });
    }
    rows = rows.slice(this.offset, this.offset + this.max);
    if (this.fields) {
      rows = rows.map((row) => {
        const picked = { _id: row._id };
        for (const key of Object.keys(this.fields)) {
          if (this.fields[key] && key in row) picked[key] = row[key];
        }
        return picked;
      });
    }
    return { data: rows };
  }
}

class MemoryCollection {
  constructor(store) {
    this.store = store;
  }
  doc(id) {
    return new MemoryDoc(this.store, id);
  }
  where(condition) {
    return new MemoryQuery(this.store, condition);
  }
  field(fields) {
    return new MemoryQuery(this.store, {}).field(fields);
  }
  orderBy(field, direction) {
    return new MemoryQuery(this.store, {}).orderBy(field, direction);
  }
  limit(max) {
    return new MemoryQuery(this.store, {}).limit(max);
  }
  async get() {
    return new MemoryQuery(this.store, {}).get();
  }
  async add({ data }) {
    const id = data._id || `auto-${++autoId}`;
    this.store.set(id, { ...data, _id: id });
    return { _id: id };
  }
}

class MemoryDb {
  constructor(seed) {
    this.collections = new Map();
    for (const [name, rows] of Object.entries(seed || {})) {
      this.collection(name);
      for (const row of rows) {
        const id = row._id || `seed-${++autoId}`;
        this.collections.get(name).set(id, { ...row, _id: id });
      }
    }
  }
  collection(name) {
    if (!this.collections.has(name)) this.collections.set(name, new Map());
    return new MemoryCollection(this.collections.get(name));
  }
  rows(name) {
    return [...this.collection(name).store.values()].map((row) => ({ ...row }));
  }
}

function createCloud({ openid = 'owner-1', db = new MemoryDb(), context } = {}) {
  const cloud = {
    DYNAMIC_CURRENT_ENV: 'test-env',
    init() {},
    database() {
      return db;
    },
    getWXContext() {
      return context || (openid ? { OPENID: openid } : {});
    }
  };
  cloud.db = db;
  return cloud;
}

function response({ status = 200, json, text, headers = {} }) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => headers[String(name).toLowerCase()] || null },
    async json() {
      if (json === undefined) throw new SyntaxError('Unexpected token < in JSON');
      return typeof json === 'function' ? json() : JSON.parse(JSON.stringify(json));
    },
    async text() {
      if (text !== undefined) return text;
      return JSON.stringify(json === undefined ? {} : json);
    }
  };
}

function loadCloudFunction(relativePath, cloud) {
  const Module = require('node:module');
  const path = require('node:path');
  const absolute = path.resolve(__dirname, '..', '..', relativePath);
  const original = Module._load;
  delete require.cache[require.resolve(absolute)];
  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') return cloud;
    return original.call(this, request, parent, isMain);
  };
  try {
    return require(absolute);
  } finally {
    Module._load = original;
  }
}

module.exports = { MemoryDb, createCloud, response, loadCloudFunction };
