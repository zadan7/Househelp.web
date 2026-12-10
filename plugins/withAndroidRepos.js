const { withProjectBuildGradle } = require('@expo/config-plugins');

// Maven repositories that `expo prebuild` does not add on its own:
//  - Notifee ships its native core (app.notifee:core) inside node_modules.
//  - Mapbox Maps SDK is hosted on Mapbox's own maven (token optional).
// Kept here so they survive `expo prebuild --clean`.
const TAG = '// @generated withAndroidRepos';
const BLOCK = `
${TAG}
allprojects {
  repositories {
    maven { url "$rootDir/../node_modules/@notifee/react-native/android/libs" }
    maven {
      url 'https://api.mapbox.com/downloads/v2/releases/maven'
      def token = project.properties['MAPBOX_DOWNLOADS_TOKEN'] ?: System.getenv('RNMAPBOX_MAPS_DOWNLOAD_TOKEN')
      if (token) {
        authentication { basic(BasicAuthentication) }
        credentials {
          username = 'mapbox'
          password = token
        }
      }
    }
  }
}
`;

module.exports = (config) =>
  withProjectBuildGradle(config, (c) => {
    if (!c.modResults.contents.includes(TAG)) c.modResults.contents += BLOCK;
    return c;
  });
