export const API_VERSION_22_0 = "22.0.0";
export const API_VERSION_22_1 = "22.1.0";
export const API_VERSION_22_2 = "22.2.0";
export const API_VERSION_22_3 = "22.3.0";
export const API_VERSION_22_4 = "22.4.0";
export const API_VERSION_22_5 = "22.5.0";
export const API_VERSION_22_6 = "22.6.0";
export const API_VERSION_22_7 = "22.7.0";
export const API_VERSION_22_8 = "22.8.0";
export const API_VERSION_22_9 = "22.9.0";
export const API_VERSION_22_10 = "22.10.0";
export const API_VERSION_22_11 = "22.11.0";
export const API_VERSION_22_12 = "22.12.0";
export const API_VERSION_22_13 = "22.13.0";
export const API_VERSION_22_14 = "22.14.0";
export const API_VERSION_22_15 = "22.15.0";
export const API_VERSION_22_16 = "22.16.0";
export const API_VERSION_22_17 = "22.17.0";

// 22.17 changed the base mode, retired TRADITIONAL for RATE (box 66) and made
// the F gain a 0-200% feedforward match (plus the base mode config messages);
// 22.16 firmware would be misread, so older firmware is not supported.
export const API_VERSION_WGFL_MIN = API_VERSION_22_17;
export const API_VERSION_WGFL_MAX = API_VERSION_22_17;

export const FW_VERSION_WGFL_MIN = "4.3.0-0";
export const FW_VERSION_WGFL_MAX = "4.6.99";

export const CONFIGURATOR = $state({
  // all versions are specified and compared using semantic versioning http://semver.org/
  API_VERSION_MIN_SUPPORTED: API_VERSION_WGFL_MIN,
  API_VERSION_MAX_SUPPORTED: API_VERSION_WGFL_MAX,

  FW_VERSION_MIN_SUPPORTED: FW_VERSION_WGFL_MIN,
  FW_VERSION_MAX_SUPPORTED: FW_VERSION_WGFL_MAX,

  connectionValid: false,
  virtualMode: false,
  virtualApiVersion: "0.0.1",
  cliEngineActive: false,
  cliEngineValid: false,
  cliTab: "",
  gitChangesetId: __COMMIT_HASH__,
  version: __APP_VERSION__,
  buildLabel: __BUILD_LABEL__,
  latestVersion: "0.0.1",
  latestVersionReleaseUrl:
    "https://github.com/WingFlight/wingflight-configurator/releases",
  allReleasesUrl:
    "https://github.com/WingFlight/wingflight-configurator/releases",
  // See user_level.js. expertMode is true only on "advanced".
  userLevel: "intermediate",
  expertMode: false,
});
