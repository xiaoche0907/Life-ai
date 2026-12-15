
const ctx = require('./ctx');
const noop = () => {};
ctx.miniLaunchShow = noop;
ctx.miniLaunchPrewarm = noop;
ctx.miniLaunchPrewarmDrop = noop;
ctx.miniLaunchTake = () => null;
ctx.miniLaunchDrop = noop;
ctx.miniLaunchKeep = () => [];
ctx.miniLaunchMap = () => ({});
ctx.miniLaunchWins = () => [];
