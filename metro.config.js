const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const config = getDefaultConfig(__dirname);

// Firebase v11+ requires .mjs and .cjs support
config.resolver.sourceExts.push('mjs', 'cjs');

config.resolver.resolveRequest = (context, moduleName, platform) => {
	if (platform === 'web' && moduleName === '@react-native-async-storage/async-storage') {
		return {
			type: 'sourceFile',
			filePath: path.resolve(__dirname, 'services/asyncStorage.web.js'),
		};
	}
	if (platform === 'web' && moduleName === '@rnmapbox/maps') {
		return {
			type: 'sourceFile',
			filePath: path.resolve(__dirname, 'services/mapbox.web.js'),
		};
	}
	return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
