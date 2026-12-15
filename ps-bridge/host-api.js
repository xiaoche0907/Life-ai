

const registry = {};
module.exports = {
  registerAction(name, fn) { registry[name] = fn; },
  _registry: registry,
};
