const { getDefaultConfig } = require("expo/metro-config");
const config = getDefaultConfig(__dirname);
const excluded = config.resolver.blockList;
config.resolver.blockList = [
  ...(Array.isArray(excluded) ? excluded : excluded ? [excluded] : []),
  /[\\/]tests[\\/]/,
];
module.exports = config;
