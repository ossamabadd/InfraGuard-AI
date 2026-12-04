const { withAppBuildGradle, withProjectBuildGradle } = require("expo/config-plugins");

// WatermelonDB 0.28 references BuildConfig.DEBUG. AGP 9 disables that class for libraries by default.
module.exports = function withAndroidBuildCompatibility(config) {
  config = withProjectBuildGradle(config, (result) => {
    const build = result.modResults;
    const flag = "project.name == 'nozbe_watermelondb'";
    if (!build.contents.includes(flag)) {
      build.contents += `
subprojects { project ->
    if (project.name == 'nozbe_watermelondb') {
        project.pluginManager.withPlugin('com.android.library') {
            project.android.buildFeatures.buildConfig = true
        }
    }
}
`;
    }
    return result;
  });
  return withAppBuildGradle(config, (result) => {
    const build = result.modResults;
    if (!build.contents.includes("CMAKE_OBJECT_PATH_MAX")) {
      // Hash long React Native codegen object paths before Windows Ninja hits MAX_PATH.
      build.contents += `
if (System.getProperty('os.name').startsWith('Windows')) {
    android.defaultConfig.externalNativeBuild.cmake.arguments '-DCMAKE_OBJECT_PATH_MAX=250'
}
`;
    }
    return result;
  });
};
