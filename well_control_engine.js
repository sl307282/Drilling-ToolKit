/**
 * Drilling ToolKit - Well Control Pure Calculation Engine
 * Pure math and validation with zero DOM dependencies.
 * Canonical internal units:
 *   Length: meters (m)
 *   Volume: barrels (bbl)
 *   Pressure: psi
 *   Mud Weight: ppg
 *   Strokes: strokes
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    const config = require('./well_control_config.js');
    module.exports = factory(config);
  } else {
    root.WellControlEngine = factory(root.WellControlConfig);
  }
}(typeof self !== 'undefined' ? self : this, function (Config) {
  'use strict';

  const CFG = Config || {
    LIMITS: {
      MAX_PLAUSIBLE_TVD_M: 10000,
      MAX_PLAUSIBLE_TVD_FT: 32808.4,
      CASING_20_MAX_SHOE_TVD_M: 3000,
      CASING_20_MAX_SHOE_TVD_FT: 9842.5,
      DEEP_WELL_THRESHOLD_M: 3000,
      MIN_PLAUSIBLE_KRP_PSI: 100,
      PUMP_OUTPUT_MIN_BBL_STK: 0.03,
      PUMP_OUTPUT_MAX_BBL_STK: 0.25
    },
    BARITE: {
      MAX_MUD_WEIGHT_PPG: 35.8,
      COEFFICIENT: 1470,
      SACK_WEIGHT_LB: 100,
      SACK_WEIGHT_KG: 45.3592,
      SURFACE_RESERVE_PERCENT: 20
    },
    PRESSURE_BADGES: {
      SAFE_MAX_RATIO: 0.75,
      CAUTION_MAX_RATIO: 0.90
    },
    KICK_CLASSIFICATION: {
      GAS_MAX_GRADIENT_PSI_FT: 0.25,
      OIL_MAX_GRADIENT_PSI_FT: 0.40,
      ASSUMED_GAS_GRADIENT_PSI_FT: 0.10
    },
    PRESSURE_FACTOR_US: 0.052,
    BBL_TO_LITERS: 158.987294928,
    METERS_TO_FEET: 3.28084
  };

  const BBL_TO_L = CFG.BBL_TO_LITERS || 158.987294928;
  const L_TO_BBL = 1 / BBL_TO_L;
  const M_TO_FT = CFG.METERS_TO_FEET || 3.28084;
  const FT_TO_M = 1 / M_TO_FT;
  const FACTOR_US = CFG.PRESSURE_FACTOR_US || 0.052;

  /**
   * Shared predicate: determines whether Jackup top-hole mode applies (hole size >= 30"),
   * where marine elevations are used and returns discharge at seabed (Mudline).
   */
  function isJackupTopHole({ flowType = '', rigType = '', holeSize = 0 } = {}) {
    if (flowType === 'subsea') return false;
    const minH = (CFG.JACKUP_MARINE_ELEVATION_MIN_HOLE_IN !== undefined) ? CFG.JACKUP_MARINE_ELEVATION_MIN_HOLE_IN : 30;
    const rt = String(rigType || '').toUpperCase();
    const hSize = parseFloat(holeSize) || 0;
    return rt === 'JACKUP' && hSize >= minH;
  }

  /**
   * Shared predicate: determines whether top-hole / spud zero-shoe mode (Shoe = 0 or blank) is allowed.
   * - Subsea Riserless: Hole Size >= 30" (42", 36", 30", Custom >= 30")
   * - Surface Stack Jackup Rig: Hole Size >= 30" (36", 42", 30", Custom >= 30")
   * - Surface Stack Land Rig: Hole Size > 20" (26", 30", 36", Custom > 20")
   */
  function isZeroShoeAllowedHole({ flowType = '', rigType = '', isRiserless = false, holeSize = 0 } = {}) {
    const hSize = parseFloat(holeSize) || 0;
    if (hSize <= 0) return false;
    if (flowType === 'subsea' || isRiserless) {
      return !!isRiserless && hSize >= 30;
    }
    const rt = String(rigType || 'LAND').toUpperCase();
    if (rt === 'JACKUP') {
      return hSize >= 30;
    }
    return hSize > 20;
  }

  function isRiserlessSpudHole(isRiserless, holeSize) {
    return isZeroShoeAllowedHole({ flowType: 'subsea', isRiserless, holeSize });
  }

  /**
   * Determine whether a Surface Stack run represents top-hole spud drilling with no BOP / casing shoe.
   * Treated as top-hole spud when either shoeTVD or shoeMD is 0 (or blank/missing).
   */
  function isTopHoleSpud({ flowType = 'surface', shoeTVD, shoeMD } = {}) {
    if (flowType === 'subsea') return false;
    const toZeroNum = (v) => {
      if (v === undefined || v === null || String(v).trim() === '') return 0;
      const n = Number(String(v).replace(',', '.'));
      return Number.isFinite(n) ? n : 0;
    };
    const shoeTvd = toZeroNum(shoeTVD);
    const shoeMd = toZeroNum(shoeMD);
    return Number(shoeTvd) === 0 || Number(shoeMd) === 0;
  }

  /**
   * Determine whether the Reference Values "Casing Annular Capacity" card should be hidden
   * (no prior casing is set yet when active hole size >= 30").
   */
  function shouldHideCasingCapacityCard(holeSize) {
    const hSize = parseFloat(holeSize);
    return Number.isFinite(hSize) && Number(hSize) >= 30;
  }

  /**
   * Helper: overlap between segment [pStart, pEnd] and interval [sStart, sEnd]
   */
  function getIntersect(pStart, pEnd, sStart, sEnd) {
    return Math.max(0, Math.min(pEnd, sEnd) - Math.max(pStart, sStart));
  }

  const SG_TO_PPG_EXACT = 8.3454;

  function isMetricMudUnit(unitOrOpts) {
    if (!unitOrOpts) return false;
    if (typeof unitOrOpts === 'object') {
      if (unitOrOpts.isMetric || unitOrOpts.isSI || unitOrOpts.si) return true;
      const u = String(unitOrOpts.densityUnit || unitOrOpts.mwUnit || unitOrOpts.unit || unitOrOpts.unitSystem || '').toLowerCase();
      return u === 'sg' || u === 'kg/l' || u === 'kgl' || u === 'm3/m' || u === 'si' || u === 'metric';
    }
    const s = String(unitOrOpts).toLowerCase();
    return s === 'sg' || s === 'kg/l' || s === 'kgl' || s === 'm3/m' || s === 'si' || s === 'metric';
  }

  /**
   * Always round Kill Mud Weight UP using IWCF rules:
   * - ppg (default): ceil(round(x, 6) * 10) / 10 (1 decimal place)
   * - SI/metric (kg/l or SG): ceil(round(x, 6) * 100) / 100 (2 decimal places)
   */
  function roundKmw(x, unitOrOpts) {
    const n = parseFloat(x);
    if (!Number.isFinite(n)) return 0;
    const micro = Math.round(n * 1e6);
    if (isMetricMudUnit(unitOrOpts)) {
      return Math.ceil(micro / 1e4) / 100;
    }
    return Math.ceil(micro / 1e5) / 10;
  }

  /**
   * Calculate Volumes and Strokes for Drilling and Subsea configurations.
   * Internal canonical inputs:
   *   All depths in meters
   *   Capacities in bbl/m or L/m (if capInLiters is true, converts to bbl/m)
   *   Pump output in bbl/stk (or L/stk if pumpInLiters is true)
   */
  function calculateVolumesAndStrokes(inputs, ref, options) {
    const opts = options || {};
    const capMultiplier = opts.capacitiesInLiters ? L_TO_BBL : 1.0;
    const pumpMultiplier = opts.pumpInLiters ? L_TO_BBL : 1.0;
    const rigType = inputs.rigType || (inputs.flowType === 'surface' ? (CFG.RIG_TYPES ? CFG.RIG_TYPES.LAND : 'LAND') : (CFG.RIG_TYPES ? CFG.RIG_TYPES.SUBSEA_FLOATER : 'SUBSEA_FLOATER'));
    const isSurface = rigType === 'JACKUP' || rigType === 'LAND' || (CFG.RIG_TYPES && (rigType === CFG.RIG_TYPES.JACKUP || rigType === CFG.RIG_TYPES.LAND)) || inputs.flowType === 'surface';
    const flowType = isSurface ? 'surface' : 'subsea';
    const hasRiser = isSurface ? false : (inputs.hasRiser !== false && inputs.sectionType !== 'riserless');
    const isRiserless = (flowType === 'subsea' && !hasRiser);
    const bopStatus = (!isRiserless && hasRiser) ? (inputs.bopStatus || 'open') : 'open';
    const spm = parseFloat(inputs.spm) || CFG.DEFAULT_SPM || 60;

    const holeMD = parseFloat(inputs.holeMD) || 0;
    const holeTVD = parseFloat(inputs.holeTVD) || 0;
    const shoeMD = parseFloat(inputs.shoeMD) || 0;
    const shoeTVD = parseFloat(inputs.shoeTVD) || 0;
    const riserLength = (!isRiserless && hasRiser) ? (parseFloat(inputs.riserLength) || 0) : 0;
    const chokeLength = (!isRiserless && hasRiser) ? (parseFloat(inputs.chokeLength) || riserLength) : 0;
    const waterDepth = (!isRiserless && flowType === 'surface' && inputs.rigType === 'JACKUP') ? (parseFloat(inputs.waterDepth) || 0) : 0;
    const airGap = (!isRiserless && flowType === 'surface' && inputs.rigType === 'JACKUP') ? (parseFloat(inputs.airGap) || 0) : 0;

    // Drillstring section lengths
    const dcLen = parseFloat(inputs.dcLength) || 0;
    const dcLen2 = parseFloat(inputs.dcLength2) || 0;
    const dcLen3 = parseFloat(inputs.dcLength3) || 0;
    const hwdpLen = parseFloat(inputs.hwdpLength) || 0;
    const dpLen = parseFloat(inputs.dpLength) || 0;
    const dpLen2 = parseFloat(inputs.dpLength2) || 0;
    const dpLen3 = parseFloat(inputs.dpLength3) || 0;

    const safeRef = ref || {};

    // Capacities (bbl/m)
    const refCaps = safeRef.capacities || {};
    let dcCap = (parseFloat(refCaps.DC) || 0) * capMultiplier;
    let dcCap2 = (parseFloat(refCaps.DC2) || 0) * capMultiplier;
    let dcCap3 = (parseFloat(refCaps.DC3) || 0) * capMultiplier;
    let hwdpCap = (parseFloat(refCaps.HWDP) || 0) * capMultiplier;
    let dpCap = (parseFloat(refCaps.DP) || 0) * capMultiplier;
    let dpCap2 = (parseFloat(refCaps.DP2) || 0) * capMultiplier;
    let dpCap3 = (parseFloat(refCaps.DP3) || 0) * capMultiplier;

    // Safe fallback tubular capacities if completely missing
    if (dcCap <= 0) dcCap = (opts.capacitiesInLiters ? 4.01 : 4.01 * L_TO_BBL) * capMultiplier;
    if (hwdpCap <= 0) hwdpCap = (opts.capacitiesInLiters ? 4.60 : 4.60 * L_TO_BBL) * capMultiplier;
    if (dpCap <= 0) dpCap = (opts.capacitiesInLiters ? 9.05 : 9.05 * L_TO_BBL) * capMultiplier;

    // Dimensions for custom hole fallback formula: (Hole_ID² - Pipe_OD²) / 1029.4 * 3.28084
    const holeOD = parseFloat(inputs.holeOD || inputs.selectedHoleSize || inputs.holeSize || 26);
    const casingID = parseFloat(inputs.casingID || inputs.conductorCasingID || (inputs.casingOD ? inputs.casingOD - 2 : 28));
    const dcOD = parseFloat(inputs.dcOD || inputs.dcSize || 6.5);
    const hwdpOD = parseFloat(inputs.hwdpOD || inputs.hwdpSize || 5.0);
    const dpOD = parseFloat(inputs.dpOD || inputs.dpSize || 5.0);

    const getFallbackOHCapBblM = (pipeOD, pipeType) => {
      const hKey = String(holeOD);
      const pKey = `${pipeOD}_${pipeType}`;
      if (CFG.ANNULAR_PRESETS_BBL_M && CFG.ANNULAR_PRESETS_BBL_M.openHole && CFG.ANNULAR_PRESETS_BBL_M.openHole[hKey]) {
        if (CFG.ANNULAR_PRESETS_BBL_M.openHole[hKey][pKey] !== undefined) {
          return CFG.ANNULAR_PRESETS_BBL_M.openHole[hKey][pKey];
        }
      }
      return Math.max(0, ((holeOD * holeOD - pipeOD * pipeOD) / 1029.4) * 3.28084);
    };

    const getFallbackCasCapBblM = (pipeOD, pipeType) => {
      const cKey = String(inputs.casingOD || (inputs.casingID ? Math.round(inputs.casingID + 2) : 30));
      const pKey = `${pipeOD}_${pipeType}`;
      if (CFG.ANNULAR_PRESETS_BBL_M && CFG.ANNULAR_PRESETS_BBL_M.casing && CFG.ANNULAR_PRESETS_BBL_M.casing[cKey]) {
        if (CFG.ANNULAR_PRESETS_BBL_M.casing[cKey][pKey] !== undefined) {
          return CFG.ANNULAR_PRESETS_BBL_M.casing[cKey][pKey];
        }
      }
      return Math.max(0, ((casingID * casingID - pipeOD * pipeOD) / 1029.4) * 3.28084);
    };

    // Annular capacities (bbl/m)
    const ohCaps = safeRef.openHoleAnnular || {};
    let ohDcCap = (parseFloat(ohCaps.DC) || 0) * capMultiplier;
    let ohDcCap2 = (parseFloat(ohCaps.DC2) || 0) * capMultiplier;
    let ohDcCap3 = (parseFloat(ohCaps.DC3) || 0) * capMultiplier;
    let ohHwdpCap = (parseFloat(ohCaps.HWDP) || 0) * capMultiplier;
    let ohDpCap = (parseFloat(ohCaps.DP) || 0) * capMultiplier;
    let ohDpCap2 = (parseFloat(ohCaps.DP2) || 0) * capMultiplier;
    let ohDpCap3 = (parseFloat(ohCaps.DP3) || 0) * capMultiplier;

    // Safe fallbacks if any open-hole capacity preset is missing or 0
    if (ohDcCap <= 0) ohDcCap = getFallbackOHCapBblM(dcOD, 'DC');
    if (ohHwdpCap <= 0) ohHwdpCap = getFallbackOHCapBblM(hwdpOD, 'HWDP');
    if (ohDpCap <= 0) ohDpCap = getFallbackOHCapBblM(dpOD, 'DP');

    const casCaps = safeRef.casingAnnular || {};
    let casDcCap = (parseFloat(casCaps.DC) || 0) * capMultiplier;
    let casDcCap2 = (parseFloat(casCaps.DC2) || 0) * capMultiplier;
    let casDcCap3 = (parseFloat(casCaps.DC3) || 0) * capMultiplier;
    let casHwdpCap = (parseFloat(casCaps.HWDP) || 0) * capMultiplier;
    let casDpCap = (parseFloat(casCaps.DP) || 0) * capMultiplier;
    let casDpCap2 = (parseFloat(casCaps.DP2) || 0) * capMultiplier;
    let casDpCap3 = (parseFloat(casCaps.DP3) || 0) * capMultiplier;

    // Safe fallbacks if any casing annular capacity preset is missing or 0
    if (casDcCap <= 0) casDcCap = getFallbackCasCapBblM(dcOD, 'DC');
    if (casHwdpCap <= 0) casHwdpCap = getFallbackCasCapBblM(hwdpOD, 'HWDP');
    if (casDpCap <= 0) casDpCap = getFallbackCasCapBblM(dpOD, 'DP');

    const riserAnnularCap = (parseFloat(safeRef.riserAnnular) || 0) * capMultiplier;
    const chokeCap = (parseFloat(safeRef.chokeCapacity) || 0) * capMultiplier;

    const pumpOutput = (parseFloat(safeRef.pumpOutput !== undefined ? safeRef.pumpOutput : inputs.pumpOutput) || 0) * pumpMultiplier;

    // 1. String Volume (bbl)
    const stringSections = [
      { name: 'DC', length: dcLen, capacity: dcCap, volume: dcLen * dcCap },
      { name: 'DC2', length: dcLen2, capacity: dcCap2, volume: dcLen2 * dcCap2 },
      { name: 'DC3', length: dcLen3, capacity: dcCap3, volume: dcLen3 * dcCap3 },
      { name: 'HWDP', length: hwdpLen, capacity: hwdpCap, volume: hwdpLen * hwdpCap },
      { name: 'DP3', length: dpLen3, capacity: dpCap3, volume: dpLen3 * dpCap3 },
      { name: 'DP2', length: dpLen2, capacity: dpCap2, volume: dpLen2 * dpCap2 },
      { name: 'DP', length: dpLen, capacity: dpCap, volume: dpLen * dpCap }
    ];

    const stringVolume = stringSections.reduce((acc, s) => acc + s.volume, 0);

    // Tubular segment positions (from bottom Hole MD upwards to surface 0)
    const dcEnd = holeMD;
    const dcStart = holeMD - dcLen;
    const dc2End = dcStart;
    const dc2Start = dcStart - dcLen2;
    const dc3End = dc2Start;
    const dc3Start = dc2Start - dcLen3;
    const hwdpEnd = dc3Start;
    const hwdpStart = dc3Start - hwdpLen;
    const dp3End = hwdpStart;
    const dp3Start = hwdpStart - dpLen3;
    const dp2End = dp3Start;
    const dp2Start = dp3Start - dpLen2;
    const dpEnd = dp2Start;
    const dpStart = 0;

    // Zero-shoe spud/top-hole check (> 20" Land, >= 30" Jackup/Subsea Riserless when Shoe MD === 0)
    const zeroShoeMode = (!Number.isFinite(shoeMD) || shoeMD <= 0) && isZeroShoeAllowedHole({
      flowType,
      rigType,
      isRiserless,
      holeSize: holeOD
    });
    const jackupTopHole = isJackupTopHole({ flowType, rigType, holeSize: holeOD });
    const jackupSeabedElev = jackupTopHole ? (waterDepth + airGap) : 0;
    const surfaceReturnTop = (jackupTopHole && jackupSeabedElev > 0) ? Math.min(holeMD, jackupSeabedElev) : 0;
    const subSeabedDepth = parseFloat(inputs.seabedDepth !== undefined ? inputs.seabedDepth : ((parseFloat(inputs.airGap) || 0) + (parseFloat(inputs.waterDepth) || 0))) || 0;
    const ohTop = zeroShoeMode
      ? (flowType === 'surface' ? surfaceReturnTop : Math.min(holeMD, subSeabedDepth))
      : shoeMD;

    // Open Hole interval: [ohTop, holeMD]
    const dcInOH = getIntersect(dcStart, dcEnd, ohTop, holeMD);
    const dc2InOH = getIntersect(dc2Start, dc2End, ohTop, holeMD);
    const dc3InOH = getIntersect(dc3Start, dc3End, ohTop, holeMD);
    const hwdpInOH = getIntersect(hwdpStart, hwdpEnd, ohTop, holeMD);
    const dp3InOH = getIntersect(dp3Start, dp3End, ohTop, holeMD);
    const dp2InOH = getIntersect(dp2Start, dp2End, ohTop, holeMD);
    const dpInOH = getIntersect(dpStart, dpEnd, ohTop, holeMD);

    const openHoleVolume = (dcInOH * ohDcCap) + (dc2InOH * ohDcCap2) + (dc3InOH * ohDcCap3) +
      (hwdpInOH * ohHwdpCap) +
      (dp3InOH * ohDpCap3) + (dp2InOH * ohDpCap2) + (dpInOH * ohDpCap);

    let casingAnnularVolume = 0;
    let annularVolBelowBop = 0;
    let riserVolume = 0;
    let chokeVolume = 0;
    let annularVolume = 0;

    if (flowType === 'surface') {
      // Casing interval: [surfaceReturnTop, shoeMD] (return goes to seabed on Jackup >= 30", else 0m surface; 0 when zeroShoeMode)
      if (!zeroShoeMode) {
        const casTop = surfaceReturnTop;
        const casBottom = Math.max(casTop, shoeMD);
        const dcInCas = getIntersect(dcStart, dcEnd, casTop, casBottom);
        const dc2InCas = getIntersect(dc2Start, dc2End, casTop, casBottom);
        const dc3InCas = getIntersect(dc3Start, dc3End, casTop, casBottom);
        const hwdpInCas = getIntersect(hwdpStart, hwdpEnd, casTop, casBottom);
        const dp3InCas = getIntersect(dp3Start, dp3End, casTop, casBottom);
        const dp2InCas = getIntersect(dp2Start, dp2End, casTop, casBottom);
        const dpInCas = getIntersect(dpStart, dpEnd, casTop, casBottom);

        casingAnnularVolume = (dcInCas * casDcCap) + (dc2InCas * casDcCap2) + (dc3InCas * casDcCap3) +
          (hwdpInCas * casHwdpCap) +
          (dp3InCas * casDpCap3) + (dp2InCas * casDpCap2) + (dpInCas * casDpCap);
      }

      annularVolume = openHoleVolume + casingAnnularVolume;
      annularVolBelowBop = annularVolume;
      riserVolume = 0;
      chokeVolume = 0;
    } else if (!hasRiser) {
      // Subsea Riserless: Casing interval is [seabedDepth, shoeMD] (0 when zeroShoeMode)
      if (!zeroShoeMode) {
        const seabedDepth = subSeabedDepth;
        const cStart = seabedDepth;
        const cEnd = Math.max(seabedDepth, shoeMD);

        const dcInCas = getIntersect(dcStart, dcEnd, cStart, cEnd);
        const dc2InCas = getIntersect(dc2Start, dc2End, cStart, cEnd);
        const dc3InCas = getIntersect(dc3Start, dc3End, cStart, cEnd);
        const hwdpInCas = getIntersect(hwdpStart, hwdpEnd, cStart, cEnd);
        const dp3InCas = getIntersect(dp3Start, dp3End, cStart, cEnd);
        const dp2InCas = getIntersect(dp2Start, dp2End, cStart, cEnd);
        const dpInCas = getIntersect(dpStart, dpEnd, cStart, cEnd);

        casingAnnularVolume = (dcInCas * casDcCap) + (dc2InCas * casDcCap2) + (dc3InCas * casDcCap3) +
          (hwdpInCas * casHwdpCap) +
          (dp3InCas * casDpCap3) + (dp2InCas * casDpCap2) + (dpInCas * casDpCap);
      }

      annularVolume = openHoleVolume + casingAnnularVolume;
      annularVolBelowBop = annularVolume;
      riserVolume = 0;
      chokeVolume = 0;
    } else {
      // Subsea: Casing interval: [riserLength, Math.max(riserLength, shoeMD)]
      const cStart = riserLength;
      const cEnd = Math.max(riserLength, shoeMD);

      const dcInCas = getIntersect(dcStart, dcEnd, cStart, cEnd);
      const dc2InCas = getIntersect(dc2Start, dc2End, cStart, cEnd);
      const dc3InCas = getIntersect(dc3Start, dc3End, cStart, cEnd);
      const hwdpInCas = getIntersect(hwdpStart, hwdpEnd, cStart, cEnd);
      const dp3InCas = getIntersect(dp3Start, dp3End, cStart, cEnd);
      const dp2InCas = getIntersect(dp2Start, dp2End, cStart, cEnd);
      const dpInCas = getIntersect(dpStart, dpEnd, cStart, cEnd);

      casingAnnularVolume = (dcInCas * casDcCap) + (dc2InCas * casDcCap2) + (dc3InCas * casDcCap3) +
        (hwdpInCas * casHwdpCap) +
        (dp3InCas * casDpCap3) + (dp2InCas * casDpCap2) + (dpInCas * casDpCap);

      annularVolBelowBop = openHoleVolume + casingAnnularVolume;

      // Riser interval: [0, riserLength]
      const dpInRiser = getIntersect(dpStart, dpEnd, 0, riserLength);
      const dp2InRiser = getIntersect(dp2Start, dp2End, 0, riserLength);
      const dp3InRiser = getIntersect(dp3Start, dp3End, 0, riserLength);
      const hwdpInRiser = getIntersect(hwdpStart, hwdpEnd, 0, riserLength);
      const dcInRiser = getIntersect(dcStart, dcEnd, 0, riserLength);
      const dc2InRiser = getIntersect(dc2Start, dc2End, 0, riserLength);
      const dc3InRiser = getIntersect(dc3Start, dc3End, 0, riserLength);

      riserVolume = (dpInRiser * riserAnnularCap) +
        (dp2InRiser * riserAnnularCap * 0.95) +
        (dp3InRiser * riserAnnularCap * 0.95) +
        (hwdpInRiser * riserAnnularCap * 0.9) +
        (dcInRiser * riserAnnularCap * 0.8) +
        (dc2InRiser * riserAnnularCap * 0.8) +
        (dc3InRiser * riserAnnularCap * 0.8);

      chokeVolume = chokeLength * chokeCap;

      if (bopStatus === 'open') {
        annularVolume = annularVolBelowBop + riserVolume;
      } else {
        annularVolume = annularVolBelowBop + chokeVolume;
      }
    }

    const totalSystemVolume = stringVolume + annularVolume;

    // Strokes calculations
    const surfaceToBitStrokes = pumpOutput > 0 ? (stringVolume / pumpOutput) : 0;
    const bitToShoeStrokes = pumpOutput > 0 ? (openHoleVolume / pumpOutput) : 0;
    const totalCycleStrokes = pumpOutput > 0 ? (totalSystemVolume / pumpOutput) : 0;
    const bottomsUpStrokes = pumpOutput > 0 ? (annularVolume / pumpOutput) : 0;
    const strokesToBop = (isSurface || !hasRiser) ? 0 : (pumpOutput > 0 ? (annularVolBelowBop / pumpOutput) : 0);
    const shoeToSurfaceStrokes = pumpOutput > 0 ? (casingAnnularVolume / pumpOutput) : 0;
    const riserDisplacementStrokes = (isSurface || !hasRiser) ? 0 : (pumpOutput > 0 ? (riserVolume / pumpOutput) : 0);
    const chokeLineStrokes = (isSurface || !hasRiser) ? 0 : (pumpOutput > 0 ? (chokeVolume / pumpOutput) : 0);

    return {
      hasRiser,
      sectionType: hasRiser ? 'risered' : 'riserless',
      stringVolume,
      openHoleVolume,
      casingAnnularVolume,
      annularVolBelowBop,
      riserVolume,
      chokeVolume,
      annularVolume,
      totalSystemVolume,
      stringSections,
      surfaceToBitStrokes,
      bitToShoeStrokes,
      totalCycleStrokes,
      bottomsUpStrokes,
      strokesToBop,
      strokesToShoe: bitToShoeStrokes,
      shoeToSurfaceStrokes,
      riserDisplacementStrokes,
      chokeLineStrokes,
      pumpOutput,
      spm,
      surfaceToBitTimeMin: spm > 0 ? surfaceToBitStrokes / spm : 0,
      bitToShoeTimeMin: spm > 0 ? bitToShoeStrokes / spm : 0,
      totalCycleTimeMin: spm > 0 ? totalCycleStrokes / spm : 0,
      bottomsUpTimeMin: spm > 0 ? bottomsUpStrokes / spm : 0,
      shoeToSurfaceTimeMin: spm > 0 ? shoeToSurfaceStrokes / spm : 0,
      lagTimeMin: spm > 0 ? bottomsUpStrokes / spm : 0
    };
  }

  /**
   * Validate Well Control Inputs (ValidationService)
   * Returns array of { severity: 'ERROR'|'WARNING'|'INFO', field: string, message: string }
   */
  function validateWellControlInputs(inputs) {
    const alerts = [];
    const limits = CFG.LIMITS;

    const holeTVD = parseFloat(inputs.holeTVD !== undefined ? inputs.holeTVD : inputs.holeTVD_m) || 0;
    const shoeTVD = parseFloat(inputs.shoeTVD !== undefined ? inputs.shoeTVD : inputs.shoeTVD_m) || 0;
    const shoeMD = parseFloat(inputs.shoeMD !== undefined ? inputs.shoeMD : inputs.shoeMD_m) || shoeTVD;
    const holeMD = parseFloat(inputs.holeMD !== undefined ? inputs.holeMD : inputs.holeMD_m) || holeTVD;
    const omw = parseFloat(inputs.omw !== undefined ? inputs.omw : inputs.omw_ppg) || 0;
    const lotEmw = parseFloat(inputs.lotEmw !== undefined ? inputs.lotEmw : inputs.lotEmw_ppg) || 0;
    const safetyFactor = parseFloat(inputs.lotSafetyFactor) || 1.0;
    const effLotEmw = lotEmw * safetyFactor;
    const krp = parseFloat(inputs.krp !== undefined ? inputs.krp : inputs.krp_psi) || 0;
    const clf = parseFloat(inputs.clf !== undefined ? inputs.clf : inputs.clf_psi) || 0;
    const sidp = parseFloat(inputs.sidp !== undefined ? inputs.sidp : inputs.sidp_psi) || 0;
    const sicp = parseFloat(inputs.sicp !== undefined ? inputs.sicp : inputs.sicp_psi) || 0;
    const pumpOutput = parseFloat(inputs.pumpOutput !== undefined ? inputs.pumpOutput : inputs.pumpOutput_bbl_stk) || 0; // in bbl/stk
    const casingSize = String(inputs.casingSize || inputs.selectedCasingSize || '');

    // BHA length check
    const dcLen = parseFloat(inputs.dcLength) || 0;
    const dcLen2 = parseFloat(inputs.dcLength2) || 0;
    const dcLen3 = parseFloat(inputs.dcLength3) || 0;
    const hwdpLen = parseFloat(inputs.hwdpLength) || 0;
    const totalBhaLen = dcLen + dcLen2 + dcLen3 + hwdpLen;

    // Rule 1: SICP < SIDP -> WARNING
    if (sicp > 0 && sidp > 0 && sicp < sidp) {
      alerts.push({
        severity: 'WARNING',
        field: 'sicp',
        message: 'SICP is lower than SIDP. Normally SICP > SIDP because the influx is lighter than drilling mud. Verify pressures before proceeding.'
      });
    }

    // Rule 2: Shoe TVD > Hole TVD -> ERROR
    if (shoeTVD > 0 && holeTVD > 0 && shoeTVD > holeTVD) {
      alerts.push({
        severity: 'ERROR',
        field: 'shoeTVD',
        message: 'Shoe TVD cannot be deeper than Hole TVD.'
      });
    }

    // Rule 3: BHA length > open-hole length / Hole TVD / MD
    const openHoleLength = Math.max(0, holeMD - shoeMD);
    if (totalBhaLen > 0 && openHoleLength > 0 && totalBhaLen > openHoleLength) {
      alerts.push({
        severity: 'WARNING',
        field: 'bhaLength',
        message: 'BHA length exceeds open-hole length; components extend into casing.'
      });
    } else if (totalBhaLen > 0 && holeMD > 0 && totalBhaLen > holeMD) {
      alerts.push({
        severity: 'WARNING',
        field: 'bhaLength',
        message: 'BHA length exceeds total depth.'
      });
    }

    // Drillstring length vs Hole MD check
    const dpLen = parseFloat(inputs.dpLength) || 0;
    const dpLen2 = parseFloat(inputs.dpLength2) || 0;
    const dpLen3 = parseFloat(inputs.dpLength3) || 0;
    const totalDsLen = totalBhaLen + dpLen + dpLen2 + dpLen3;
    if (holeMD > 0 && totalDsLen > 0 && Math.abs(totalDsLen - holeMD) > 5) {
      alerts.push({
        severity: 'WARNING',
        field: 'dpLength',
        message: 'Total drillstring length does not match Hole MD.'
      });
    }

    // Calculate KMW exact to evaluate Rule 4
    const holeTVD_ft = holeTVD * M_TO_FT;
    const shoeTVD_ft = shoeTVD * M_TO_FT;
    const rawKmw = (holeTVD_ft > 0 && FACTOR_US > 0) ? (omw + (sidp / (FACTOR_US * holeTVD_ft))) : omw;

    // Rule 4: KMW >= LOT EMW -> ERROR
    if (effLotEmw > 0 && rawKmw >= effLotEmw) {
      alerts.push({
        severity: 'ERROR',
        field: 'lotEmw',
        message: 'Kill mud weight equals or exceeds LOT EMW. Formation will fracture during kill. Consider bullheading or volumetric method.'
      });
    }

    // Rule 5: MAASP < 0 -> ERROR
    const maasp = (effLotEmw - omw) * FACTOR_US * shoeTVD_ft;
    if (effLotEmw > 0 && omw > 0 && maasp < 0) {
      alerts.push({
        severity: 'ERROR',
        field: 'omw',
        message: 'Initial MAASP is negative. Current mud weight already exceeds LOT EMW.'
      });
    }

    // Rule 6: Dynamic MAASP < 0 or initial dynamic SICP < 0 -> WARNING
    if (inputs.flowType === 'subsea') {
      const dynMaasp = maasp - clf;
      const dynSicp = sicp - clf;
      if (clf > 0 && (dynMaasp < 0 || dynSicp < 0)) {
        alerts.push({
          severity: 'WARNING',
          field: 'clf',
          message: 'Choke line friction exceeds available margin. Risk of shoe fracture when circulating.'
        });
      }
    }

    // Rule 7: Plausibility checks (WARNING)
    const rigType = inputs.rigType || (inputs.flowType === 'surface' ? (CFG.RIG_TYPES ? CFG.RIG_TYPES.LAND : 'LAND') : (CFG.RIG_TYPES ? CFG.RIG_TYPES.SUBSEA_FLOATER : 'SUBSEA_FLOATER'));
    const isLand = rigType === 'LAND' || (CFG.RIG_TYPES && rigType === CFG.RIG_TYPES.LAND);
    const isJackup = rigType === 'JACKUP' || (CFG.RIG_TYPES && rigType === CFG.RIG_TYPES.JACKUP);
    const maxTvdLimit = isLand ? (limits.MAX_PLAUSIBLE_TVD_LAND_M || 9000) : limits.MAX_PLAUSIBLE_TVD_M;

    // - TVD > 9,000 m (LAND) or > 10,000 m (Offshore / Subsea / Jackup)
    if (holeTVD > maxTvdLimit) {
      alerts.push({
        severity: 'WARNING',
        field: 'holeTVD',
        message: isLand
          ? 'Unusually deep well for land operations (> 9,000 m). Verify depth inputs.'
          : 'Unusually deep well. Verify depth inputs.'
      });
    }

    // Jackup Marine Elevations Check (Strictly gated by hole size >= JACKUP_MARINE_ELEVATION_MIN_HOLE_IN)
    if (isJackup) {
      const holeSizeVal = parseFloat(inputs.selectedHoleSize || inputs.holeSize || inputs.casingSize) || 0;
      const minJackupHole = (CFG.JACKUP_MARINE_ELEVATION_MIN_HOLE_IN !== undefined) ? CFG.JACKUP_MARINE_ELEVATION_MIN_HOLE_IN : 30;
      if (holeSizeVal >= minJackupHole) {
        const airGapRaw = inputs.airGap;
        const waterDepthRaw = inputs.waterDepth;
        const airGap = (airGapRaw !== undefined && airGapRaw !== null && airGapRaw !== '') ? parseFloat(airGapRaw) : NaN;
        const waterDepth = (waterDepthRaw !== undefined && waterDepthRaw !== null && waterDepthRaw !== '') ? parseFloat(waterDepthRaw) : NaN;

        if (isNaN(airGap) || airGap <= 0) {
          alerts.push({
            severity: 'ERROR',
            field: 'airGap',
            message: 'Air Gap is required and must be greater than 0 for Jackup operations with hole size ≥ 30".'
          });
        }
        if (isNaN(waterDepth) || waterDepth <= 0) {
          alerts.push({
            severity: 'ERROR',
            field: 'waterDepth',
            message: 'Water Depth is required and must be greater than 0 for Jackup operations with hole size ≥ 30".'
          });
        }
        if (!isNaN(airGap) && airGap > 0 && !isNaN(waterDepth) && waterDepth > 0) {
          const mudline = airGap + waterDepth;
          if (shoeTVD > 0 && shoeTVD <= mudline) {
            alerts.push({
              severity: 'ERROR',
              field: 'shoeTVD',
              message: 'Casing shoe TVD cannot be at or above the mudline.'
            });
          } else if (shoeTVD > 0 && shoeTVD < mudline + (CFG.JACKUP_SHOE_BELOW_MUDLINE_MIN_M || 30)) {
            alerts.push({
              severity: 'WARNING',
              field: 'shoeTVD',
              message: 'Casing shoe is less than 30 m below the mudline. Verify shallow casing setting depth.'
            });
          }
        }
      }
    }

    // - 20" casing shoe > 3,000 m
    const is20Inch = casingSize.includes('20') || casingSize.startsWith('20');
    if (is20Inch && shoeTVD > limits.CASING_20_MAX_SHOE_TVD_M) {
      alerts.push({
        severity: 'WARNING',
        field: 'shoeTVD',
        message: `20" casing shoe at ${Math.round(shoeTVD)} m is unusually deep. Verify casing programme.`
      });
    }

    // - KRP < 100 psi for TVD > 3,000 m
    if (holeTVD > limits.DEEP_WELL_THRESHOLD_M && krp > 0 && krp < limits.MIN_PLAUSIBLE_KRP_PSI) {
      alerts.push({
        severity: 'WARNING',
        field: 'krp',
        message: 'KRP seems unusually low for this depth. Verify pump rate and pressure.'
      });
    }

    // - Pump output outside 0.03 to 0.25 bbl/stk
    if (pumpOutput > 0 && (pumpOutput < limits.PUMP_OUTPUT_MIN_BBL_STK || pumpOutput > limits.PUMP_OUTPUT_MAX_BBL_STK)) {
      alerts.push({
        severity: 'WARNING',
        field: 'pumpOutput',
        message: `Pump output is outside typical range (${limits.PUMP_OUTPUT_MIN_BBL_STK}-${limits.PUMP_OUTPUT_MAX_BBL_STK} bbl/stk).`
      });
    }

    Object.defineProperty(alerts, 'hasError', {
      get() { return this.some(a => a.severity === 'ERROR'); }
    });
    Object.defineProperty(alerts, 'hasWarning', {
      get() { return this.some(a => a.severity === 'WARNING'); }
    });
    Object.defineProperty(alerts, 'alerts', {
      get() { return this; }
    });
    return alerts;
  }

  /**
   * Determine Pressure Status Flag (Green, Yellow, Red) and margin
   */
  function getPressureStatus(currentVal, maxLimit) {
    if (!maxLimit || maxLimit <= 0) {
      return { status: 'safe', label: 'Safe margin', color: 'green', ratio: 0, margin: 0 };
    }
    const ratio = currentVal / maxLimit;
    const margin = maxLimit - currentVal;
    if (ratio < CFG.PRESSURE_BADGES.SAFE_MAX_RATIO) {
      return { status: 'safe', label: 'Safe margin', color: 'green', ratio, margin };
    }
    if (ratio <= CFG.PRESSURE_BADGES.CAUTION_MAX_RATIO) {
      return { status: 'caution', label: 'Caution: approaching limit', color: 'yellow', ratio, margin };
    }
    return { status: 'danger', label: 'DANGER: exceeds safe limit', color: 'red', ratio, margin };
  }

  /**
   * Compute Subsea Riser Margin & BHP Loss for any mud weight (OMW or KMW).
   * All depths in meters RKB; densities in ppg; 0.170604 = 0.052 * 3.28084 psi/m per ppg.
   */
  function computeSubseaRiserMargin(params) {
    const p = params || {};
    const mwPpg = parseFloat(p.mwPpg) || 0;
    const swPpg = parseFloat(p.seawaterDensityPpg) || 0;
    const waterDepthM = parseFloat(p.waterDepthM) || 0;
    const airGapM = parseFloat(p.airGapM) || 0;
    const riserLengthM = parseFloat(p.riserLengthM) || 0;
    const holeTvdM = parseFloat(p.holeTvdM) || 0;
    const PSI_PER_M_PPG = 0.170604;

    const hasWdOrAg = (p.waterDepthM !== undefined && p.waterDepthM !== null && Number.isFinite(parseFloat(p.waterDepthM))) ||
      (p.airGapM !== undefined && p.airGapM !== null && Number.isFinite(parseFloat(p.airGapM)));
    const riserHeightM = hasWdOrAg ? (waterDepthM + airGapM) : riserLengthM;

    const lossPsi = PSI_PER_M_PPG * ((mwPpg * riserHeightM) - (swPpg * waterDepthM));
    if (lossPsi <= 0) {
      return {
        riserHeightM,
        lossPsi: 0,
        deltaBhpPsi: 0,
        riserMarginPpg: 0
      };
    }
    const belowRiserTvdM = holeTvdM - riserHeightM;
    const riserMarginPpg = belowRiserTvdM > 0 ? (lossPsi / (PSI_PER_M_PPG * belowRiserTvdM)) : 0;
    return {
      riserHeightM,
      lossPsi,
      deltaBhpPsi: -lossPsi,
      riserMarginPpg
    };
  }

  /**
   * Calculate Full Kill Sheet Parameters
   */
  function calculateKillSheet(inputs, options) {
    const opts = options || {};
    const metricMud = isMetricMudUnit(inputs) || isMetricMudUnit(opts);
    const lotSafetyFactor = parseFloat(inputs.lotSafetyFactor) || 1.0;

    const holeTVD = parseFloat(inputs.holeTVD !== undefined ? inputs.holeTVD : inputs.holeTVD_m) || 0;
    const shoeTVD = parseFloat(inputs.shoeTVD !== undefined ? inputs.shoeTVD : inputs.shoeTVD_m) || 0;
    const omw = parseFloat(inputs.omw !== undefined ? inputs.omw : inputs.omw_ppg) || 0;
    const lotEmw = parseFloat(inputs.lotEmw !== undefined ? inputs.lotEmw : inputs.lotEmw_ppg) || 0;
    const krp = parseFloat(inputs.krp !== undefined ? inputs.krp : inputs.krp_psi) || 0;
    const clf = parseFloat(inputs.clf !== undefined ? inputs.clf : inputs.clf_psi) || 0;
    const sidp = parseFloat(inputs.sidp !== undefined ? inputs.sidp : inputs.sidp_psi) || 0;
    const sicp = parseFloat(inputs.sicp !== undefined ? inputs.sicp : inputs.sicp_psi) || 0;
    const strokes = parseFloat(inputs.surfaceToBitStrokes !== undefined ? inputs.surfaceToBitStrokes : inputs.strokes) || 0;

    const holeTVD_ft = holeTVD * M_TO_FT;
    const shoeTVD_ft = shoeTVD * M_TO_FT;

    const effLotEmw = lotEmw * lotSafetyFactor;

    const rigType = inputs.rigType || (inputs.flowType === 'surface' ? (CFG.RIG_TYPES ? CFG.RIG_TYPES.LAND : 'LAND') : (CFG.RIG_TYPES ? CFG.RIG_TYPES.SUBSEA_FLOATER : 'SUBSEA_FLOATER'));
    const isSurface = rigType === 'JACKUP' || rigType === 'LAND' || (CFG.RIG_TYPES && (rigType === CFG.RIG_TYPES.JACKUP || rigType === CFG.RIG_TYPES.LAND)) || inputs.flowType === 'surface';

    // 1. Initial MAASP = (EMW_eff - OMW) * 0.052 * Shoe TVD_ft
    const maasp = Math.max(0, (effLotEmw - omw) * FACTOR_US * shoeTVD_ft);
    let dynMaasp = maasp;
    let dynSicp = sicp;
    let initialChokePressure = sicp;

    if (!isSurface) {
      dynMaasp = Math.max(0, maasp - clf);
      dynSicp = Math.max(0, sicp - clf);
      initialChokePressure = dynSicp;
    } else {
      const surfaceFriction = inputs.hasSurfaceManifoldFriction ? (parseFloat(inputs.surfaceManifoldFriction) || 0) : 0;
      dynMaasp = Math.max(0, maasp - surfaceFriction);
      initialChokePressure = Math.max(0, sicp - surfaceFriction);
      dynSicp = initialChokePressure;
    }

    // 2. Kill Mud Weight
    // KMW calculated (exact) = OMW + SIDP / (0.052 * TVD_ft)
    const rawKmw = holeTVD_ft > 0 ? (omw + (sidp / (FACTOR_US * holeTVD_ft))) : omw;
    const kmwUsed = metricMud
      ? (roundKmw(rawKmw / SG_TO_PPG_EXACT, 'SG') * SG_TO_PPG_EXACT)
      : roundKmw(rawKmw);

    // Extra overbalance from rounding (psi) = (KMW_used - KMW_exact) * 0.052 * TVD_ft
    const extraOverbalancePsi = (kmwUsed - rawKmw) * FACTOR_US * holeTVD_ft;

    // 3. ICP = SIDP + KRP
    const icp = sidp + krp;

    // 4. FCP = KRP * KMW_used / OMW (shown to 1 decimal)
    const fcp = omw > 0 ? (krp * (kmwUsed / omw)) : 0;

    // 5. MAASP After Kill for both exact and rounded KMW
    const maaspAfterKillRounded = Math.max(0, (effLotEmw - kmwUsed) * FACTOR_US * shoeTVD_ft);
    const maaspAfterKillExact = Math.max(0, (effLotEmw - rawKmw) * FACTOR_US * shoeTVD_ft);

    // 6. Pressure Drop per 100 Strokes
    const pressDropTotal = icp - fcp;
    const pressDrop100 = strokes > 0 ? (pressDropTotal / strokes) * 100 : 0;

    // 7. Pressure Status Badges
    const sicpStatus = getPressureStatus(sicp, maasp);
    const dynSicpStatus = getPressureStatus(dynSicp, dynMaasp);
    const kmwVsLotStatus = getPressureStatus(kmwUsed, effLotEmw);

    // 8. Barite and Kill Mud Calculation
    let baritePer100Bbl = 0;
    let bariteError = null;
    if (kmwUsed >= CFG.BARITE.MAX_MUD_WEIGHT_PPG) {
      bariteError = 'Cannot weight mud beyond barite theoretical limit (35.8 ppg).';
    } else if (kmwUsed > omw) {
      baritePer100Bbl = CFG.BARITE.COEFFICIENT * (kmwUsed - omw) / (CFG.BARITE.MAX_MUD_WEIGHT_PPG - kmwUsed);
    }
    const bariteSacksPer100BblDisplay = baritePer100Bbl > 0 ? (Math.ceil(baritePer100Bbl * 100 - 1e-9) / 100) : 0;

    const parseOptNum = (v) => {
      if (v === undefined || v === null || v === '') return NaN;
      const n = parseFloat(v);
      return Number.isFinite(n) ? n : NaN;
    };
    const killSysVol = parseOptNum(inputs.killSystemVolume !== undefined ? inputs.killSystemVolume : inputs.killSystemVolume_bbl);
    const totalSysVol = parseOptNum(inputs.totalSystemVolume !== undefined ? inputs.totalSystemVolume : inputs.totalSystemVolume_bbl);
    const strVol = parseOptNum(inputs.stringVolume !== undefined ? inputs.stringVolume : inputs.stringVolume_bbl);
    const annVol = parseOptNum(inputs.annularVolume !== undefined ? inputs.annularVolume : inputs.annulusVolume_bbl);
    const customVol = parseOptNum(inputs.customVolumeToMix);
    const defaultVolToMix = Number.isFinite(killSysVol)
      ? killSysVol
      : (Number.isFinite(totalSysVol)
          ? totalSysVol
          : ((Number.isFinite(strVol) ? strVol : 0) + (Number.isFinite(annVol) ? annVol : 0)));
    const baseVolumeBbl = (Number.isFinite(customVol) && customVol > 0) ? customVol : defaultVolToMix;
    const useSurfaceReserve = inputs.addSurfaceReserve !== undefined
      ? !!inputs.addSurfaceReserve
      : (inputs.addReserve !== undefined ? !!inputs.addReserve : false);
    const reserveMultiplier = useSurfaceReserve ? (1 + (CFG.BARITE.SURFACE_RESERVE_PERCENT / 100)) : 1.0;
    const volToMix = baseVolumeBbl * reserveMultiplier;
    const totalBariteSacks = (baritePer100Bbl > 0 && volToMix > 0) ? Math.ceil(baritePer100Bbl * (volToMix / 100)) : 0;
    const totalBariteTonnes = totalBariteSacks * 100 / 2204.62;

    // 9. Kick Classification
    const pitGain = parseFloat(inputs.pitGain) || 0;
    const bottomAnnCap = parseFloat(inputs.bottomAnnularCapacityBblPerFt) || 0.05; // bbl/ft
    let influxHeightFt = 0;
    let influxGradientPsiFt = 0;
    let influxDensityPpg = 0;
    let influxClassification = 'No Influx Data';

    if (pitGain > 0 && bottomAnnCap > 0) {
      influxHeightFt = pitGain / bottomAnnCap;
      if (influxHeightFt > 0) {
        influxGradientPsiFt = (omw * FACTOR_US) - ((sicp - sidp) / influxHeightFt);
        influxDensityPpg = influxGradientPsiFt / FACTOR_US;

        if (influxGradientPsiFt < 0 || influxGradientPsiFt > (omw * FACTOR_US)) {
          influxClassification = 'Uncertain influx type - check pressure readings.';
        } else if (influxGradientPsiFt < CFG.KICK_CLASSIFICATION.GAS_MAX_GRADIENT_PSI_FT) {
          influxClassification = 'Gas influx (high expansion risk)';
        } else if (influxGradientPsiFt <= CFG.KICK_CLASSIFICATION.OIL_MAX_GRADIENT_PSI_FT) {
          influxClassification = 'Oil / gas-oil mix';
        } else {
          influxClassification = 'Salt water / formation water';
        }
      }
    }

    // 10. Kick Tolerance
    // KT: maximum kick volume (bbl) the well can tolerate without fracturing shoe
    const gasGrad = CFG.KICK_CLASSIFICATION.ASSUMED_GAS_GRADIENT_PSI_FT || 0.10;
    const mudGrad = omw * FACTOR_US;
    let kickToleranceBbl = 0;
    if (bottomAnnCap > 0 && (mudGrad - gasGrad) > 0) {
      const maxInfluxHeight = maasp / (mudGrad - gasGrad);
      kickToleranceBbl = maxInfluxHeight * bottomAnnCap;
    }

    // 11. Subsea Margins (Only for SUBSEA_FLOATER)
    let riserHeightM = 0;
    let riserMarginPpg = 0;
    let riserMarginWithKmwPpg = 0;
    let bhpReductionPsi = 0;
    let deltaBhpPsi = 0;
    let subseaDisconnectWarning = '';
    const rawWd = inputs.waterDepth !== undefined ? inputs.waterDepth : inputs.waterDepth_m;
    const parsedWd = parseFloat(rawWd);
    const parsedRiser = parseFloat(inputs.riserLength);
    const waterDepthM = Number.isFinite(parsedWd)
      ? parsedWd
      : (Number.isFinite(parsedRiser) ? parsedRiser : 0);

    const rawAg = inputs.airGap !== undefined ? inputs.airGap : inputs.airGap_m;
    const parsedAg = parseFloat(rawAg);
    const airGapM = Number.isFinite(parsedAg) ? parsedAg : (CFG.DEFAULT_AIR_GAP_M || 0);

    const rawSw = inputs.seawaterDensity !== undefined ? inputs.seawaterDensity : inputs.seawaterDensity_ppg;
    const parsedSw = parseFloat(rawSw);
    const seawaterDensity = Number.isFinite(parsedSw) ? parsedSw : (CFG.DEFAULT_SEAWATER_DENSITY_PPG || 8.55);

    const waterDepthFt = waterDepthM * M_TO_FT;
    const airGapFt = airGapM * M_TO_FT;

    if (!isSurface) {
      const omwMargin = computeSubseaRiserMargin({
        mwPpg: omw,
        seawaterDensityPpg: seawaterDensity,
        waterDepthM,
        airGapM,
        riserLengthM: Number.isFinite(parsedRiser) ? parsedRiser : (waterDepthM + airGapM),
        holeTvdM: holeTVD
      });
      const kmwMargin = computeSubseaRiserMargin({
        mwPpg: kmwUsed,
        seawaterDensityPpg: seawaterDensity,
        waterDepthM,
        airGapM,
        riserLengthM: Number.isFinite(parsedRiser) ? parsedRiser : (waterDepthM + airGapM),
        holeTvdM: holeTVD
      });
      riserHeightM = omwMargin.riserHeightM;
      riserMarginPpg = omwMargin.riserMarginPpg;
      riserMarginWithKmwPpg = kmwMargin.riserMarginPpg;
      bhpReductionPsi = omwMargin.lossPsi;
      deltaBhpPsi = omwMargin.deltaBhpPsi;

      subseaDisconnectWarning = bhpReductionPsi > 200
        ? 'Unlatching LMRP reduces BHP by ' + Math.round(bhpReductionPsi) + ' psi (' + riserMarginPpg.toFixed(2) + ' ppg equivalent). Ensure well is properly shut-in or weighted pill is spotted before disconnect.'
        : '';
    }

    // 12. Optional Trip Margin
    const tripMarginPpg = parseFloat(inputs.tripMargin) || 0;
    const recommendedMudWeightPpg = kmwUsed + tripMarginPpg;

    return {
      holeTVD,
      shoeTVD,
      holeTVD_ft,
      shoeTVD_ft,
      omw,
      lotEmw,
      effLotEmw,
      lotSafetyFactor,
      krp,
      clf,
      sidp,
      sicp,
      maasp,
      dynMaasp,
      dynSicp,
      initialChokePressure,
      tripMarginPpg,
      recommendedMudWeightPpg,
      isSurface,
      rigType,
      rawKmw,
      kmwExact: rawKmw,
      kmwUsed,
      extraOverbalancePsi,
      icp,
      fcp,
      maaspAfterKillRounded,
      maaspAfterKillExact,
      pressDropTotal,
      pressDrop100,
      sicpStatus,
      dynSicpStatus,
      kmwVsLotStatus,
      baritePer100Bbl,
      bariteSacksPer100Bbl: baritePer100Bbl,
      bariteSacksPer100BblDisplay,
      bariteLimitExceeded: bariteError,
      bariteError,
      baseVolumeBbl,
      volToMix,
      volToMix_bbl: volToMix,
      totalBariteSacks,
      totalBariteTonnes,
      pitGain,
      influxHeightFt,
      influxGradientPsiFt,
      influxDensityPpg,
      influxClassification,
      kickToleranceBbl,
      waterDepthM,
      airGapM,
      riserHeightM,
      seawaterDensity,
      riserMarginPpg,
      riserMarginWithKmwPpg,
      bhpReductionPsi,
      deltaBhpPsi,
      kickData: {
        influxHeight_ft: influxHeightFt,
        influxGradient_psi_ft: influxGradientPsiFt,
        influxDensity_ppg: influxDensityPpg,
        classification: influxClassification,
        kickTolerance_bbl: kickToleranceBbl,
        isExceeded: pitGain > kickToleranceBbl
      },
      statuses: {
        sicpStatus,
        dynSicpStatus,
        kmwVsLotStatus
      },
      subseaMargins: {
        waterDepthFt,
        airGapFt,
        riserHeightM,
        riserMarginPpg,
        riserMarginWithKmwPpg,
        bhpReductionPsi,
        deltaBhpPsi,
        disconnectWarning: subseaDisconnectWarning
      }
    };
  }

  /**
   * Generate Step-down Schedule
   * Supports:
   *   Method: 'wait_weight' (single circulation step-down) or 'drillers' (two circulations)
   *   Interval: stroke count (e.g. 50, 100, 200) or time minutes
   *   Tapered drillstring allocation: section-by-section proportional friction drop
   */
  function generateStepDownSchedule(params) {
    const method = (params.method === 'drillers' || params.method === "driller's") ? 'drillers' : 'wait_weight';
    const totalStrokes = Math.round(params.strokes !== undefined ? params.strokes : (params.totalStrokes || 0));
    const icp = params.icp || 0;
    const fcp = params.fcp || 0;
    const sicp = params.sicp || 0;
    const spm = params.spm || 60;
    const stepInterval = params.stepInterval || 100; // in strokes
    const isTapered = !!params.isTapered;
    const stringSections = params.stringSections || [];
    const maasp = params.maasp || 0;

    const schedule = [];

    if (totalStrokes <= 0) return schedule;

    // Helper to calculate DP pressure at a given stroke
    function getDrillPipePressure(stk) {
      if (stk <= 0) return icp;
      if (stk >= totalStrokes) return fcp;

      if (!isTapered || stringSections.length <= 1) {
        // Standard linear drop
        return icp - (((icp - fcp) / totalStrokes) * stk);
      }

      // Tapered string calculation:
      // Allocate total drop (icp - fcp) across sections proportionally
      // Each section's share proportional to length / (cap^2.4) or similar friction factor
      let cumulativeStrokes = 0;
      let cumulativeDrop = 0;
      const totalDrop = icp - fcp;

      // Calculate relative friction weighting for each section
      const weights = stringSections.map(s => {
        const cap = s.capacity > 0 ? s.capacity : 0.05;
        // Hydraulic friction loss is inversely proportional to diameter^4.8 or capacity^2.4
        return (s.length || 0) / Math.pow(cap, 2.4);
      });
      const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;

      for (let i = 0; i < stringSections.length; i++) {
        const sec = stringSections[i];
        const secStrokes = params.pumpOutput > 0 ? (sec.volume / params.pumpOutput) : (totalStrokes / stringSections.length);
        const secDrop = totalDrop * (weights[i] / totalWeight);

        if (stk <= cumulativeStrokes + secStrokes) {
          const frac = (stk - cumulativeStrokes) / (secStrokes || 1);
          return icp - (cumulativeDrop + (secDrop * frac));
        }

        cumulativeStrokes += secStrokes;
        cumulativeDrop += secDrop;
      }

      return fcp;
    }

    // Wait & Weight Schedule
    if (method === 'wait_weight') {
      let curStk = 0;
      while (curStk < totalStrokes) {
        const dpPressure = getDrillPipePressure(curStk);
        const elapsedMin = spm > 0 ? (curStk / spm) : 0;
        // Choke pressure holds SICP during string displacement
        const chokePressure = sicp;
        const shoePressureExceeded = chokePressure > maasp;

        schedule.push({
          strokes: curStk,
          elapsedTimeMin: elapsedMin,
          drillPipePressure: dpPressure,
          chokePressure,
          shoePressureExceeded,
          label: curStk === 0 ? 'Surface' : ''
        });

        curStk += stepInterval;
      }

      // Bit point
      const bitElapsedMin = spm > 0 ? (totalStrokes / spm) : 0;
      schedule.push({
        strokes: totalStrokes,
        elapsedTimeMin: bitElapsedMin,
        drillPipePressure: fcp,
        chokePressure: sicp,
        shoePressureExceeded: sicp > maasp,
        label: 'Bit'
      });
    } else {
      // Driller's Method: 2 circulations
      // Circulation 1: Influx out (hold DP at ICP)
      const circ1Strokes = params.bottomsUpStrokes || totalStrokes * 2;
      let curStk = 0;
      while (curStk <= circ1Strokes) {
        schedule.push({
          circulation: 1,
          strokes: curStk,
          elapsedTimeMin: spm > 0 ? curStk / spm : 0,
          drillPipePressure: icp,
          chokePressure: sicp,
          shoePressureExceeded: sicp > maasp,
          label: curStk === 0 ? 'Start Circ 1' : (curStk === circ1Strokes ? 'Influx Out' : '')
        });
        curStk += stepInterval;
      }

      // Circulation 2: Kill mud in (step down ICP to FCP over surface-to-bit, then hold FCP)
      curStk = 0;
      while (curStk < totalStrokes) {
        const dpPressure = getDrillPipePressure(curStk);
        schedule.push({
          circulation: 2,
          strokes: curStk,
          elapsedTimeMin: spm > 0 ? curStk / spm : 0,
          drillPipePressure: dpPressure,
          chokePressure: sicp,
          shoePressureExceeded: sicp > maasp,
          label: curStk === 0 ? 'Start Circ 2' : ''
        });
        curStk += stepInterval;
      }
      schedule.push({
        circulation: 2,
        strokes: totalStrokes,
        elapsedTimeMin: spm > 0 ? totalStrokes / spm : 0,
        drillPipePressure: fcp,
        chokePressure: sicp,
        shoePressureExceeded: sicp > maasp,
        label: 'Bit (Circ 2)'
      });
    }

    return schedule.map(row => {
      const min = row.elapsedTimeMin || 0;
      const timeFormatted = min >= 60
        ? (Math.floor(min / 60) + 'h ' + Math.round(min % 60) + 'm')
        : (min.toFixed(1) + ' min');
      return {
        ...row,
        stroke: row.strokes,
        dpPressure: row.drillPipePressure,
        timeMin: min,
        note: row.label,
        timeFormatted
      };
    });
  }

  /**
   * Centralized Marine Segment Volume & Stroke Calculator (Subsea Riserless & Risered)
   * Exact oilfield formulas:
   *   - Pipe capacity (bbl/ft) = ID_in² / 1029.4
   *   - Annular capacity (bbl/ft) = (Hole_in² - OD_in²) / 1029.4
   *   - Plain geometric capacity (bbl/ft) = D_in² / 1029.4
   *   - bbl/m = bbl/ft * 3.28084
   */
  function calculateMarineSegmentVolumes(inputs, ref, options) {
    const opts = options || {};
    const FT_PER_M = 3.28084;
    const bblFtPipe = (id) => (id * id) / 1029.4;
    const bblMPipe = (id) => bblFtPipe(id) * FT_PER_M;
    const bblFtAnn = (d1, d2) => Math.max(0, ((d1 * d1) - (d2 * d2)) / 1029.4);
    const bblMAnn = (d1, d2) => bblFtAnn(d1, d2) * FT_PER_M;
    const bblFtGeo = (d) => (d * d) / 1029.4;
    const bblMGeo = (d) => bblFtGeo(d) * FT_PER_M;

    const holeSize = parseFloat(inputs.holeSize || inputs.holeOD || inputs.selectedHoleSize || 36);
    const casingID = parseFloat(inputs.casingID || inputs.conductorCasingID || 28.0);
    const airGap = parseFloat(inputs.airGap !== undefined ? inputs.airGap : 25);
    const waterDepth = parseFloat(inputs.waterDepth !== undefined ? inputs.waterDepth : 300);
    const seabedDepth = parseFloat(inputs.seabedDepth !== undefined ? inputs.seabedDepth : (airGap + waterDepth));

    const returnsMode = (inputs.returnsMode || (inputs.hasRiser === false || inputs.sectionType === 'riserless' ? 'riserless' : 'risered'));
    const isRiserless = (returnsMode === 'riserless');
    const hasRiser = !isRiserless;
    const riserID = parseFloat(inputs.riserID || 18.75);
    const riserLength = hasRiser ? parseFloat(inputs.riserLength || seabedDepth) : 0;

    const holeMD = parseFloat(inputs.holeMD || 0);
    const shoeMD = parseFloat(inputs.shoeMD || 0);

    // Capacities in bbl/m
    const capMultiplier = opts.capacitiesInLiters ? (1 / 158.987295) : 1.0;
    const safeRef = ref || {};
    const refCaps = safeRef.capacities || {};
    const refOH = safeRef.openHoleAnnular || {};
    const refCas = safeRef.casingAnnular || {};

    let pumpOutput = parseFloat(inputs.pumpOutput);
    if (isNaN(pumpOutput) || pumpOutput <= 0) {
      if (safeRef && safeRef.pumpOutput) {
        pumpOutput = parseFloat(safeRef.pumpOutput) * capMultiplier;
      } else {
        pumpOutput = 0.1176;
      }
    }
    const spm = parseFloat(inputs.spm || 60);

    // Drillstring lengths
    const dcLen = parseFloat(inputs.dcLength || 0);
    const dcLen2 = parseFloat(inputs.dcLength2 || 0);
    const dcLen3 = parseFloat(inputs.dcLength3 || 0);
    const hwdpLen = parseFloat(inputs.hwdpLength || 0);
    const dpLen = parseFloat(inputs.dpLength || 0);
    const dpLen2 = parseFloat(inputs.dpLength2 || 0);
    const dpLen3 = parseFloat(inputs.dpLength3 || 0);

    // Tubular ODs and IDs
    const dcOD = parseFloat(inputs.dcOD || 6.5);
    const dcID = parseFloat(inputs.dcID || 2.8125);
    const dc2OD = parseFloat(inputs.dc2OD || dcOD);
    const dc2ID = parseFloat(inputs.dc2ID || dcID);
    const dc3OD = parseFloat(inputs.dc3OD || dcOD);
    const dc3ID = parseFloat(inputs.dc3ID || dcID);

    const hwdpOD = parseFloat(inputs.hwdpOD || 5.0);
    const hwdpID = parseFloat(inputs.hwdpID || 3.0);

    const dpOD = parseFloat(inputs.dpOD || 5.0);
    const dpID = parseFloat(inputs.dpID || 4.276);
    const dp2OD = parseFloat(inputs.dp2OD || dpOD);
    const dp2ID = parseFloat(inputs.dp2ID || dpID);
    const dp3OD = parseFloat(inputs.dp3OD || dpOD);
    const dp3ID = parseFloat(inputs.dp3ID || dpID);

    const isReasonablePipeCap = (capBblM) => (typeof capBblM === 'number' && !isNaN(capBblM) && capBblM > 0.001 && capBblM < 0.5);

    const getSafePipeCap = (refVal, idInches) => {
      const calcCap = bblMPipe(idInches);
      if (opts.useRefCapacities && refVal !== undefined && refVal !== null) {
        const parsed = parseFloat(refVal) * capMultiplier;
        if (isReasonablePipeCap(parsed)) {
          return parsed;
        }
      }
      return calcCap;
    };

    const dcCap = getSafePipeCap(refCaps.DC, dcID);
    const dcCap2 = getSafePipeCap(refCaps.DC2, dc2ID);
    const dcCap3 = getSafePipeCap(refCaps.DC3, dc3ID);
    const hwdpCap = getSafePipeCap(refCaps.HWDP, hwdpID);
    const dpCap = getSafePipeCap(refCaps.DP, dpID);
    const dpCap2 = getSafePipeCap(refCaps.DP2, dp2ID);
    const dpCap3 = getSafePipeCap(refCaps.DP3, dp3ID);

    // 1. A: String Volume (bbl)
    const stringVolume = (dcLen * dcCap) + (dcLen2 * dcCap2) + (dcLen3 * dcCap3) +
                         (hwdpLen * hwdpCap) +
                         (dpLen * dpCap) + (dpLen2 * dpCap2) + (dpLen3 * dpCap3);

    // Tubular segment positions (measured bottom-up from Hole MD to surface 0)
    const dcEnd = holeMD;
    const dcStart = holeMD - dcLen;
    const dc2End = dcStart;
    const dc2Start = dcStart - dcLen2;
    const dc3End = dc2Start;
    const dc3Start = dc2Start - dcLen3;
    const hwdpEnd = dc3Start;
    const hwdpStart = dc3Start - hwdpLen;
    const dp3End = hwdpStart;
    const dp3Start = hwdpStart - dpLen3;
    const dp2End = dp3Start;
    const dp2Start = dp3Start - dpLen2;
    const dpEnd = dp2Start;
    const dpStart = 0;

    // Helper: segment overlap
    const overlap = (p1, p2, i1, i2) => Math.max(0, Math.min(p2, i2) - Math.max(p1, i1));

    // 2. Open Hole Interval: [seabedDepth, holeMD] when spud (>30" riserless & Shoe MD = 0), else [shoeMD, holeMD]
    const hasNoPriorCasing = isRiserlessSpudHole(isRiserless, holeSize) && (!Number.isFinite(shoeMD) || shoeMD <= 0);
    const ohTop = hasNoPriorCasing ? seabedDepth : shoeMD;
    const ohLen = Math.max(0, holeMD - ohTop);
    const dcInOH = overlap(dcStart, dcEnd, ohTop, holeMD);
    const dc2InOH = overlap(dc2Start, dc2End, ohTop, holeMD);
    const dc3InOH = overlap(dc3Start, dc3End, ohTop, holeMD);
    const hwdpInOH = overlap(hwdpStart, hwdpEnd, ohTop, holeMD);
    const dp3InOH = overlap(dp3Start, dp3End, ohTop, holeMD);
    const dp2InOH = overlap(dp2Start, dp2End, ohTop, holeMD);
    const dpInOH = overlap(dpStart, dpEnd, ohTop, holeMD);

    const getSafeAnnCap = (refVal, d1, d2) => {
      const calcCap = bblMAnn(d1, d2);
      if (opts.useRefCapacities && refVal !== undefined && refVal !== null) {
        const parsed = parseFloat(refVal) * capMultiplier;
        if (typeof parsed === 'number' && !isNaN(parsed) && parsed > 0) {
          return parsed;
        }
      }
      return calcCap;
    };

    const openHoleAnnularCapDC = getSafeAnnCap(refOH.DC, holeSize, dcOD);
    const openHoleAnnularCapDC2 = getSafeAnnCap(refOH.DC2, holeSize, dc2OD);
    const openHoleAnnularCapDC3 = getSafeAnnCap(refOH.DC3, holeSize, dc3OD);
    const openHoleAnnularCapHWDP = getSafeAnnCap(refOH.HWDP, holeSize, hwdpOD);
    const openHoleAnnularCapDP = getSafeAnnCap(refOH.DP, holeSize, dpOD);

    const openHoleAnnularVolume = (dcInOH * openHoleAnnularCapDC) +
                                  (dc2InOH * openHoleAnnularCapDC2) +
                                  (dc3InOH * openHoleAnnularCapDC3) +
                                  (hwdpInOH * openHoleAnnularCapHWDP) +
                                  (dp3InOH * openHoleAnnularCapDP) +
                                  (dp2InOH * openHoleAnnularCapDP) +
                                  (dpInOH * openHoleAnnularCapDP);

    const openHoleGeometricVolume = ohLen * bblMGeo(holeSize);

    // 3. Cased Hole Interval:
    // In spud > 30" riserless mode with Shoe MD = 0, no prior casing is set (all cased metrics = 0)
    // In Riserless mode with prior casing: [seabedDepth, shoeMD]
    // In With Riser mode: [riserLength, shoeMD]
    const casedTop = isRiserless ? seabedDepth : riserLength;
    const casedBottom = hasNoPriorCasing ? casedTop : Math.max(casedTop, shoeMD);
    const casedLen = hasNoPriorCasing ? 0 : Math.max(0, casedBottom - casedTop);

    const dcInCas = hasNoPriorCasing ? 0 : overlap(dcStart, dcEnd, casedTop, casedBottom);
    const dc2InCas = hasNoPriorCasing ? 0 : overlap(dc2Start, dc2End, casedTop, casedBottom);
    const dc3InCas = hasNoPriorCasing ? 0 : overlap(dc3Start, dc3End, casedTop, casedBottom);
    const hwdpInCas = hasNoPriorCasing ? 0 : overlap(hwdpStart, hwdpEnd, casedTop, casedBottom);
    const dp3InCas = hasNoPriorCasing ? 0 : overlap(dp3Start, dp3End, casedTop, casedBottom);
    const dp2InCas = hasNoPriorCasing ? 0 : overlap(dp2Start, dp2End, casedTop, casedBottom);
    const dpInCas = hasNoPriorCasing ? 0 : overlap(dpStart, dpEnd, casedTop, casedBottom);

    const casAnnCapDC = getSafeAnnCap(refCas.DC, casingID, dcOD);
    const casAnnCapDC2 = getSafeAnnCap(refCas.DC2, casingID, dc2OD);
    const casAnnCapDC3 = getSafeAnnCap(refCas.DC3, casingID, dc3OD);
    const casAnnCapHWDP = getSafeAnnCap(refCas.HWDP, casingID, hwdpOD);
    const casAnnCapDP = getSafeAnnCap(refCas.DP, casingID, dpOD);

    const casedAnnularVolume = hasNoPriorCasing ? 0 : (
      (dcInCas * casAnnCapDC) +
      (dc2InCas * casAnnCapDC2) +
      (dc3InCas * casAnnCapDC3) +
      (hwdpInCas * casAnnCapHWDP) +
      (dp3InCas * casAnnCapDP) +
      (dp2InCas * casAnnCapDP) +
      (dpInCas * casAnnCapDP)
    );

    const casedGeometricVolume = hasNoPriorCasing ? 0 : (casedLen * bblMGeo(casingID));

    // 4. D: Bit to Seabed Annular Volume = B + C
    const bitToSeabedAnnularVolume = openHoleAnnularVolume + casedAnnularVolume;

    // 5. E: Riser Annular Volume
    let riserAnnularVolume = 0;
    if (hasRiser && riserLength > 0) {
      const dpInRiser = overlap(dpStart, dpEnd, 0, riserLength);
      const dp2InRiser = overlap(dp2Start, dp2End, 0, riserLength);
      const dp3InRiser = overlap(dp3Start, dp3End, 0, riserLength);
      const hwdpInRiser = overlap(hwdpStart, hwdpEnd, 0, riserLength);
      const dcInRiser = overlap(dcStart, dcEnd, 0, riserLength);
      const dc2InRiser = overlap(dc2Start, dc2End, 0, riserLength);
      const dc3InRiser = overlap(dc3Start, dc3End, 0, riserLength);

      const riserAnnCapDP = bblMAnn(riserID, dpOD);
      const riserAnnCapHWDP = bblMAnn(riserID, hwdpOD);
      const riserAnnCapDC = bblMAnn(riserID, dcOD);

      riserAnnularVolume = (dpInRiser * riserAnnCapDP) +
                           (dp2InRiser * riserAnnCapDP) +
                           (dp3InRiser * riserAnnCapDP) +
                           (hwdpInRiser * riserAnnCapHWDP) +
                           (dcInRiser * riserAnnCapDC) +
                           (dc2InRiser * riserAnnCapDC) +
                           (dc3InRiser * riserAnnCapDC);
    }

    // Total Annulus
    const totalAnnulusVolume = bitToSeabedAnnularVolume + riserAnnularVolume;

    // 6. G: Total System Volume = A + Total Annulus
    const totalSystemVolume = stringVolume + totalAnnulusVolume;

    // Strokes calculations = ceil(volume / pumpOutput)
    const calcStk = (v) => (pumpOutput > 0 ? Math.ceil(v / pumpOutput) : 0);
    const surfaceToBitStrokes = calcStk(stringVolume);
    const bitToShoeStrokes = calcStk(openHoleAnnularVolume);
    const shoeToSeabedStrokes = hasNoPriorCasing ? 0 : calcStk(casedAnnularVolume);
    const bitToSeabedStrokes = calcStk(bitToSeabedAnnularVolume);
    const bottomsUpStrokes = isRiserless ? bitToSeabedStrokes : calcStk(totalAnnulusVolume);
    const totalCycleStrokes = calcStk(totalSystemVolume);

    // Times at SPM
    const calcTimeMin = (stk) => (spm > 0 ? stk / spm : 0);

    return {
      isRiserless,
      hasNoPriorCasing,
      hasRiser,
      returnsMode,
      holeSize,
      casingID,
      seabedDepth,
      airGap,
      waterDepth,
      pumpOutput,
      spm,
      volumes: {
        stringVolume,
        openHoleAnnularVolume,
        openHoleGeometricVolume,
        casedAnnularVolume,
        casedGeometricVolume,
        bitToSeabedAnnularVolume,
        riserAnnularVolume,
        totalAnnulusVolume,
        totalSystemVolume
      },
      strokes: {
        surfaceToBitStrokes,
        bitToShoeStrokes,
        shoeToSeabedStrokes,
        bitToSeabedStrokes,
        bottomsUpStrokes,
        totalCycleStrokes
      },
      timesMin: {
        surfaceToBit: calcTimeMin(surfaceToBitStrokes),
        bitToShoe: calcTimeMin(bitToShoeStrokes),
        shoeToSeabed: hasNoPriorCasing ? 0 : calcTimeMin(shoeToSeabedStrokes),
        bitToSeabed: calcTimeMin(bitToSeabedStrokes),
        bottomsUp: calcTimeMin(bottomsUpStrokes),
        totalCycle: calcTimeMin(totalCycleStrokes)
      },
      intervals: {
        surfaceToBit: `0 m – ${holeMD} m`,
        bitToShoe: hasNoPriorCasing ? `${seabedDepth} m – ${holeMD} m` : `${shoeMD} m – ${holeMD} m`,
        shoeToSeabed: hasNoPriorCasing ? 'No prior casing set (Open hole from seabed)' : `${seabedDepth} m – ${shoeMD} m`,
        bitToSeabed: `${seabedDepth} m – ${holeMD} m`,
        bottomsUp: isRiserless ? `${seabedDepth} m – ${holeMD} m` : `0 m – ${holeMD} m`,
        totalCycle: `Full Circulation`
      }
    };
  }

  /**
   * Three-way Marine Elevations solver:
   * Core relationship: Seabed Depth from RKB = Air Gap + Water Depth.
   * Tracks up to 2 most recently edited fields; the 3rd field is computed.
   */
  function solveMarineElevations(params) {
    const ALL_FIELDS = ['airGap', 'waterDepth', 'seabed'];
    const round2 = (v) => {
      const r = Math.round((v + Number.EPSILON) * 100) / 100;
      return r === 0 ? 0 : r;
    };
    const formatClean = (v) => String(round2(v));

    const parseTok = (raw) => {
      if (raw === null || raw === undefined) return { status: 'empty', val: null };
      if (typeof raw === 'number') {
        if (!Number.isFinite(raw)) return { status: 'invalid', val: null };
        return raw < 0 ? { status: 'negative', val: raw } : { status: 'valid', val: raw };
      }
      const s = String(raw).trim().replace(',', '.');
      if (s === '') return { status: 'empty', val: null };
      // Reject partial decimal/exponent tokens safely without NaN
      if (s === '-' || s === '+' || s === '.' || s === '-.' || s === '+.' || /[eE][+-]?$/.test(s)) {
        return { status: 'invalid', val: null };
      }
      const num = Number(s);
      if (!Number.isFinite(num)) return { status: 'invalid', val: null };
      return num < 0 ? { status: 'negative', val: num } : { status: 'valid', val: num };
    };

    const rawValues = {
      airGap: params && params.airGap !== undefined && params.airGap !== null ? String(params.airGap) : '',
      waterDepth: params && params.waterDepth !== undefined && params.waterDepth !== null ? String(params.waterDepth) : '',
      seabed: params && params.seabed !== undefined && params.seabed !== null ? String(params.seabed) : ''
    };
    const changedField = (params && ALL_FIELDS.includes(params.changedField)) ? params.changedField : null;
    const prevAutoField = (params && ALL_FIELDS.includes(params.prevAutoField)) ? params.prevAutoField : null;
    let nextOrder = Array.isArray(params && params.editOrder)
      ? params.editOrder.filter((f, idx, arr) => ALL_FIELDS.includes(f) && arr.indexOf(f) === idx)
      : [];

    if (params && params.badInput) {
      return {
        values: rawValues,
        editOrder: nextOrder,
        autoField: prevAutoField,
        error: null,
        ignoredInvalid: true
      };
    }

    const parsed = {
      airGap: parseTok(rawValues.airGap),
      waterDepth: parseTok(rawValues.waterDepth),
      seabed: parseTok(rawValues.seabed)
    };

    if (changedField && parsed[changedField].status === 'invalid') {
      return {
        values: rawValues,
        editOrder: nextOrder,
        autoField: prevAutoField,
        error: null,
        ignoredInvalid: true
      };
    }

    const nextValues = {
      airGap: parsed.airGap.status === 'invalid' ? '' : rawValues.airGap,
      waterDepth: parsed.waterDepth.status === 'invalid' ? '' : rawValues.waterDepth,
      seabed: parsed.seabed.status === 'invalid' ? '' : rawValues.seabed
    };

    if (changedField) {
      if (parsed[changedField].status === 'empty') {
        nextValues[changedField] = '';
        nextOrder = nextOrder.filter((f) => f !== changedField);
        if (prevAutoField && prevAutoField !== changedField && nextOrder.length < 2) {
          nextValues[prevAutoField] = '';
        }
      } else {
        nextOrder = nextOrder.filter((f) => f !== changedField && parsed[f].status !== 'empty' && parsed[f].status !== 'invalid');
        nextOrder.push(changedField);
        if (nextOrder.length > 2) {
          nextOrder = nextOrder.slice(nextOrder.length - 2);
        }
      }
    } else {
      nextOrder = nextOrder.filter((f) => parsed[f].status !== 'empty' && parsed[f].status !== 'invalid').slice(-2);
    }

    // Check negative direct input
    const negField = nextOrder.find((f) => parsed[f].status === 'negative');
    if (negField) {
      const targetIfAny = nextOrder.length === 2 ? ALL_FIELDS.find((f) => !nextOrder.includes(f)) : null;
      if (targetIfAny) nextValues[targetIfAny] = '';
      return {
        values: nextValues,
        editOrder: nextOrder,
        autoField: null,
        error: { field: negField, message: 'Elevation values cannot be negative' }
      };
    }

    if (nextOrder.length < 2) {
      return {
        values: nextValues,
        editOrder: nextOrder,
        autoField: null,
        error: null
      };
    }

    const target = ALL_FIELDS.find((f) => !nextOrder.includes(f));
    if (changedField === target && parsed[target].status === 'empty') {
      return {
        values: nextValues,
        editOrder: nextOrder,
        autoField: null,
        error: null
      };
    }

    let error = null;
    if (target === 'seabed') {
      const sum = round2(parsed.airGap.val + parsed.waterDepth.val);
      nextValues.seabed = formatClean(sum);
    } else if (target === 'airGap') {
      const diff = round2(parsed.seabed.val - parsed.waterDepth.val);
      if (diff < 0) {
        nextValues.airGap = '';
        error = { field: 'airGap', message: 'Seabed Depth must be greater than Water Depth' };
      } else {
        nextValues.airGap = formatClean(diff);
      }
    } else if (target === 'waterDepth') {
      const diff = round2(parsed.seabed.val - parsed.airGap.val);
      if (diff < 0) {
        nextValues.waterDepth = '';
        error = { field: 'waterDepth', message: 'Seabed Depth must be greater than Air Gap' };
      } else {
        nextValues.waterDepth = formatClean(diff);
      }
    }

    return {
      values: nextValues,
      editOrder: nextOrder,
      autoField: target,
      error
    };
  }

  // =========================================================================
  // WELLBORE DEPTH VALIDATION & INPUT GUARD (Shared across Surface & Subsea)
  // =========================================================================
  function isValidNonNegDecimalString(raw) {
    if (raw === undefined || raw === null) return false;
    const s = String(raw).trim();
    if (s === '') return true;
    // Strict non-negative decimal characters only: digits + at most one '.' (no sign, exponent, letters)
    return /^(?:\d+(?:\.\d*)?|\.\d+)$/.test(s);
  }

  function parseCleanDepthNum(raw) {
    if (raw === undefined || raw === null) return NaN;
    const s = String(raw).trim();
    if (s === '' || s === '.') return NaN;
    if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(s)) return NaN;
    const n = Number(s);
    return Number.isFinite(n) ? n : NaN;
  }

  function fmtCleanDepthVal(num) {
    if (num === undefined || num === null || !Number.isFinite(num)) return '';
    return String(Math.round(num * 1000000) / 1000000);
  }

  /**
   * Input-time keystroke/paste guard for Hole TVD, Hole MD, Shoe TVD, Shoe MD.
   * Rejects non-numeric, negative, multi-decimal, or Shoe values exceeding Hole limits,
   * and prevents Shoe entry while Hole TVD / Hole MD is empty or 0.
   */
  function guardDepthInputChange({
    field,
    candidateRaw,
    prevValidRaw = '',
    wellType = 'vertical',
    holeTVD = '',
    holeMD = '',
    allowZeroWithoutHole = false,
    unitLabel = 'm'
  }) {
    const rawStr = candidateRaw === undefined || candidateRaw === null ? '' : String(candidateRaw);
    const trimmed = rawStr.trim();
    const u = unitLabel ? ` ${unitLabel}` : '';

    if (trimmed !== rawStr && rawStr !== '') {
      // Reject whitespace-padded junk unless trimming leaves clean empty
      if (trimmed === '' || !isValidNonNegDecimalString(trimmed)) {
        return {
          accepted: false,
          value: String(prevValidRaw ?? ''),
          reasonCode: 'INVALID_FORMAT',
          message: 'Enter numbers only (no negatives or letters)'
        };
      }
    }

    if (trimmed === '') {
      return { accepted: true, value: '', num: NaN };
    }

    if (trimmed === '.') {
      // Allow leading '.' only if dependency requirement for Shoe fields is already satisfied
      if (field === 'shoeTVD') {
        const hTvdNum = parseCleanDepthNum(holeTVD);
        if (!Number.isFinite(hTvdNum) || hTvdNum <= 0) {
          return {
            accepted: false,
            value: String(prevValidRaw ?? ''),
            reasonCode: 'NEED_HOLE_TVD',
            message: 'Enter Hole TVD first'
          };
        }
      } else if (field === 'shoeMD') {
        const hMdNum = parseCleanDepthNum(holeMD);
        if (!Number.isFinite(hMdNum) || hMdNum <= 0) {
          return {
            accepted: false,
            value: String(prevValidRaw ?? ''),
            reasonCode: 'NEED_HOLE_MD',
            message: wellType === 'vertical' ? 'Enter Hole TVD first' : 'Enter Hole MD first'
          };
        }
      }
      return { accepted: true, value: trimmed, num: NaN };
    }

    if (!isValidNonNegDecimalString(trimmed)) {
      return {
        accepted: false,
        value: String(prevValidRaw ?? ''),
        reasonCode: 'INVALID_FORMAT',
        message: 'Enter a valid non-negative number'
      };
    }

    const candNum = parseCleanDepthNum(trimmed);
    const hTvdNum = parseCleanDepthNum(holeTVD);
    const hMdNum = parseCleanDepthNum(holeMD);

    if (field === 'shoeTVD') {
      if (!(allowZeroWithoutHole && candNum === 0) && (!Number.isFinite(hTvdNum) || hTvdNum <= 0)) {
        return {
          accepted: false,
          value: String(prevValidRaw ?? ''),
          reasonCode: 'NEED_HOLE_TVD',
          message: 'Enter Hole TVD first'
        };
      }
      if (Number.isFinite(candNum) && Number.isFinite(hTvdNum) && hTvdNum > 0 && candNum > hTvdNum) {
        return {
          accepted: false,
          value: String(prevValidRaw ?? ''),
          reasonCode: 'EXCEEDS_HOLE_TVD',
          message: `Shoe TVD cannot be greater than Hole TVD (${fmtCleanDepthVal(hTvdNum)}${u})`
        };
      }
    }

    if (field === 'shoeMD') {
      const effHoleMd = (wellType === 'vertical') ? hTvdNum : hMdNum;
      if (!(allowZeroWithoutHole && candNum === 0) && (!Number.isFinite(effHoleMd) || effHoleMd <= 0)) {
        return {
          accepted: false,
          value: String(prevValidRaw ?? ''),
          reasonCode: 'NEED_HOLE_MD',
          message: wellType === 'vertical' ? 'Enter Hole TVD first' : 'Enter Hole MD first'
        };
      }
      if (Number.isFinite(candNum) && Number.isFinite(effHoleMd) && effHoleMd > 0 && candNum > effHoleMd) {
        return {
          accepted: false,
          value: String(prevValidRaw ?? ''),
          reasonCode: 'EXCEEDS_HOLE_MD',
          message: `Shoe MD cannot be greater than Hole MD (${fmtCleanDepthVal(effHoleMd)}${u})`
        };
      }
    }

    return { accepted: true, value: trimmed, num: candNum };
  }

  /**
   * Automatically reconciles/clamps Shoe TVD & Shoe MD when Hole TVD or Hole MD is lowered
   * or cleared so the UI never stays in a Shoe > Hole invalid state.
   */
  function reconcileDepthsOnHoleChange({
    changedField,
    wellType = 'vertical',
    holeTVD = '',
    holeMD = '',
    shoeTVD = '',
    shoeMD = ''
  }) {
    let nextHoleTvd = holeTVD === undefined || holeTVD === null ? '' : String(holeTVD).trim();
    let nextHoleMd = holeMD === undefined || holeMD === null ? '' : String(holeMD).trim();
    let nextShoeTvd = shoeTVD === undefined || shoeTVD === null ? '' : String(shoeTVD).trim();
    let nextShoeMd = shoeMD === undefined || shoeMD === null ? '' : String(shoeMD).trim();
    const notices = {};

    if (wellType === 'vertical') {
      if (changedField === 'holeMD') {
        nextHoleTvd = nextHoleMd;
      } else {
        nextHoleMd = nextHoleTvd;
      }
      const hVal = parseCleanDepthNum(nextHoleTvd);
      const sVal = parseCleanDepthNum(nextShoeTvd);
      if (!Number.isFinite(hVal) || hVal <= 0) {
        if (nextShoeTvd !== '' || nextShoeMd !== '') {
          nextShoeTvd = '';
          nextShoeMd = '';
          notices.shoeTVD = 'Enter Hole TVD first';
        }
      } else if (Number.isFinite(sVal) && sVal > hVal) {
        const clamped = fmtCleanDepthVal(hVal);
        nextShoeTvd = clamped;
        nextShoeMd = clamped;
        notices.shoeTVD = 'Shoe TVD adjusted to match Hole TVD';
      } else {
        nextShoeMd = nextShoeTvd;
      }
      return {
        holeTVD: nextHoleTvd,
        holeMD: nextHoleMd,
        shoeTVD: nextShoeTvd,
        shoeMD: nextShoeMd,
        notices
      };
    }

    // Horizontal Well
    if (changedField === 'holeTVD') {
      const hTvdVal = parseCleanDepthNum(nextHoleTvd);
      const sTvdVal = parseCleanDepthNum(nextShoeTvd);
      if (!Number.isFinite(hTvdVal) || hTvdVal <= 0) {
        if (nextShoeTvd !== '') {
          nextShoeTvd = '';
          notices.shoeTVD = 'Enter Hole TVD first';
        }
      } else if (Number.isFinite(sTvdVal) && sTvdVal > hTvdVal) {
        nextShoeTvd = fmtCleanDepthVal(hTvdVal);
        notices.shoeTVD = 'Shoe TVD adjusted to match Hole TVD';
      }
    }

    if (changedField === 'holeMD' || changedField === 'holeTVD') {
      const hMdVal = parseCleanDepthNum(nextHoleMd);
      const sMdVal = parseCleanDepthNum(nextShoeMd);
      if (!Number.isFinite(hMdVal) || hMdVal <= 0) {
        if (nextShoeMd !== '' && changedField === 'holeMD') {
          nextShoeMd = '';
          notices.shoeMD = 'Enter Hole MD first';
        }
      } else if (Number.isFinite(sMdVal) && sMdVal > hMdVal) {
        nextShoeMd = fmtCleanDepthVal(hMdVal);
        notices.shoeMD = 'Shoe MD adjusted to match Hole MD';
      }
    }

    return {
      holeTVD: nextHoleTvd,
      holeMD: nextHoleMd,
      shoeTVD: nextShoeTvd,
      shoeMD: nextShoeMd,
      notices
    };
  }

  /**
   * Single shared validator enforcing Rules 1-6 across all wellbore calculators
   * (Surface Stack, Subsea Riserless, Subsea With Riser, Vertical & Horizontal).
   */
  function validateWellboreDepths({
    holeTVD,
    holeMD,
    shoeTVD,
    shoeMD,
    wellType = 'vertical',
    flowType = '',
    rigType = '',
    isRiserless = false,
    isWithRiser = false,
    holeSize = 0,
    seabedDepth = '',
    waterDepth = '',
    airGap = '',
    riserLength = '',
    unitLabel = 'm',
    requirePositive = false
  }) {
    const u = unitLabel ? ` ${unitLabel}` : '';
    const errors = [];
    const byField = {};
    const addErr = (field, message) => {
      errors.push({ field, message });
      if (!byField[field]) byField[field] = message;
    };

    const rawCheck = [
      ['holeTVD', holeTVD, 'Hole TVD'],
      ['holeMD', holeMD, 'Hole MD'],
      ['shoeTVD', shoeTVD, 'Shoe TVD'],
      ['shoeMD', shoeMD, 'Shoe MD']
    ];
    if (isWithRiser) {
      rawCheck.push(
        ['waterDepth', waterDepth, 'Water Depth'],
        ['airGap', airGap, 'Air Gap'],
        ['riserLength', riserLength, 'Riser Length']
      );
    }

    rawCheck.forEach(([key, val, label]) => {
      if (val === undefined || val === null || String(val).trim() === '') return;
      if (typeof val === 'number') {
        if (!Number.isFinite(val) || val < 0) addErr(key, `${label} must be >= 0`);
      } else if (!isValidNonNegDecimalString(String(val))) {
        addErr(key, `${label} must be a non-negative number`);
      }
    });

    const hTVD = parseCleanDepthNum(holeTVD);
    const hMD = parseCleanDepthNum(holeMD);
    const sTVD = parseCleanDepthNum(shoeTVD);
    const sMD = parseCleanDepthNum(shoeMD);
    const effectiveFlow = (isRiserless || isWithRiser) ? 'subsea' : (flowType || 'surface');
    const allowZeroShoe = isZeroShoeAllowedHole({
      flowType: effectiveFlow,
      rigType: rigType || (effectiveFlow === 'surface' ? 'LAND' : 'SUBSEA_FLOATER'),
      isRiserless,
      holeSize
    });
    const sTvdZeroOrBlank = !Number.isFinite(sTVD) || sTVD === 0;
    const sMdZeroOrBlank = !Number.isFinite(sMD) || sMD === 0;
    const bypassZeroShoeRequirement = allowZeroShoe && sTvdZeroOrBlank && sMdZeroOrBlank;

    if (requirePositive) {
      if (!Number.isFinite(hTVD) || hTVD <= 0) addErr('holeTVD', 'Hole TVD must be greater than 0');
      if (!Number.isFinite(hMD) || hMD <= 0) addErr('holeMD', 'Hole MD must be greater than 0');
      if (!bypassZeroShoeRequirement) {
        if (!Number.isFinite(sTVD) || sTVD <= 0) addErr('shoeTVD', 'Shoe TVD must be greater than 0');
        if (!Number.isFinite(sMD) || sMD <= 0) addErr('shoeMD', 'Shoe MD must be greater than 0');
      }
    }

    // Rule 1: Shoe TVD <= Hole TVD
    if (Number.isFinite(sTVD) && !(allowZeroShoe && sTVD === 0) && (!Number.isFinite(hTVD) || hTVD <= 0)) {
      addErr('shoeTVD', 'Enter Hole TVD first');
    } else if (Number.isFinite(sTVD) && Number.isFinite(hTVD) && hTVD > 0 && sTVD > hTVD) {
      addErr('shoeTVD', `Shoe TVD cannot be greater than Hole TVD (${fmtCleanDepthVal(hTVD)}${u})`);
    }

    // Rule 2: Shoe MD <= Hole MD (strictly Shoe MD < Hole MD in With Riser mode)
    if (Number.isFinite(sMD) && !(allowZeroShoe && sMD === 0) && (!Number.isFinite(hMD) || hMD <= 0)) {
      addErr('shoeMD', wellType === 'vertical' ? 'Enter Hole TVD first' : 'Enter Hole MD first');
    } else if (Number.isFinite(sMD) && Number.isFinite(hMD) && hMD > 0) {
      if (isWithRiser && sMD >= hMD) {
        addErr('shoeMD', `Hole MD must be greater than Shoe MD (${fmtCleanDepthVal(sMD)}${u})`);
      } else if (sMD > hMD) {
        addErr('shoeMD', `Shoe MD cannot be greater than Hole MD (${fmtCleanDepthVal(hMD)}${u})`);
      }
    }

    // Rule 3: MD >= TVD
    if (Number.isFinite(hMD) && Number.isFinite(hTVD) && hTVD > 0 && hMD < hTVD) {
      addErr('holeMD', `Hole MD cannot be less than Hole TVD (${fmtCleanDepthVal(hTVD)}${u})`);
    }
    if (Number.isFinite(sMD) && Number.isFinite(sTVD) && sTVD > 0 && sMD < sTVD) {
      addErr('shoeMD', `Shoe MD cannot be less than Shoe TVD (${fmtCleanDepthVal(sTVD)}${u})`);
    }

    // Rule 5: Riserless mode - Seabed Depth > 0, < Hole MD, and (< Shoe MD unless spud >30" with Shoe MD = 0)
    if (isRiserless) {
      const sb = parseCleanDepthNum(seabedDepth);
      if (requirePositive && (!Number.isFinite(sb) || sb <= 0)) {
        addErr('seabedDepth', 'Seabed depth must be greater than 0');
      } else if (Number.isFinite(sb) && sb > 0) {
        if (Number.isFinite(hMD) && hMD > 0 && sb >= hMD) {
          addErr('seabedDepth', 'Seabed depth must be less than Hole MD');
        }
        if (!bypassZeroShoeRequirement && Number.isFinite(sMD) && sMD > 0 && sb >= sMD) {
          addErr('shoeMD', 'Shoe is above the seabed');
        }
      }
    }

    // Rule 5b: Jackup top-hole (>= 30") return-to-seabed check
    if (effectiveFlow === 'surface' && isJackupTopHole({ flowType: 'surface', rigType, holeSize })) {
      const sb = parseCleanDepthNum(seabedDepth);
      const wd = parseCleanDepthNum(waterDepth);
      const ag = parseCleanDepthNum(airGap);
      const mudline = (Number.isFinite(sb) && sb > 0)
        ? sb
        : ((Number.isFinite(wd) && wd > 0 && Number.isFinite(ag) && ag >= 0) ? (wd + ag) : 0);
      if (mudline > 0) {
        if (Number.isFinite(hMD) && hMD > 0 && mudline >= hMD) {
          addErr('holeMD', 'Hole MD must be greater than seabed depth');
        }
        if (!bypassZeroShoeRequirement && Number.isFinite(sMD) && sMD > 0 && mudline >= sMD) {
          addErr('shoeMD', 'Shoe is above the seabed');
        }
      }
    }

    // Rule 6: With-Riser mode - waterDepth > 0, airGap >= 0, riserLength (BOP depth) > 0, shoeMD > riserLength, holeMD > shoeMD
    if (isWithRiser) {
      const wdTrim = waterDepth === undefined || waterDepth === null ? '' : String(waterDepth).trim();
      const agTrim = airGap === undefined || airGap === null ? '' : String(airGap).trim();
      const rlTrim = riserLength === undefined || riserLength === null ? '' : String(riserLength).trim();
      const wd = parseCleanDepthNum(waterDepth);
      const ag = parseCleanDepthNum(airGap);
      const rl = parseCleanDepthNum(riserLength);

      if ((wdTrim !== '' && (!Number.isFinite(wd) || wd <= 0)) || (requirePositive && (!Number.isFinite(wd) || wd <= 0))) {
        addErr('waterDepth', 'Water Depth must be greater than 0');
      }
      if ((agTrim !== '' && (!Number.isFinite(ag) || ag < 0)) || (requirePositive && (!Number.isFinite(ag) || ag < 0))) {
        addErr('airGap', 'Air Gap must be 0 or greater');
      }
      if ((rlTrim !== '' && (!Number.isFinite(rl) || rl <= 0)) || (requirePositive && (!Number.isFinite(rl) || rl <= 0))) {
        addErr('riserLength', 'Riser Length (BOP depth) must be greater than 0');
      }
      if (Number.isFinite(rl) && rl > 0 && Number.isFinite(sMD) && sMD > 0 && sMD <= rl) {
        addErr('shoeMD', `Shoe MD must be greater than BOP depth (${fmtCleanDepthVal(rl)}${u})`);
      }
    }

    return {
      valid: errors.length === 0,
      errors,
      byField
    };
  }

  // =========================================================================
  // SHARED AUTO-CALCULATED DP 1 LENGTH & STRING COMPONENT GUARDS
  // Formula: DP 1 Length = Hole MD - sum(ALL other active string component lengths)
  // =========================================================================
  function sumOtherStringComponents(components, excludeKey = null) {
    let sum = 0;
    let hasInvalid = false;
    const entries = Array.isArray(components)
      ? components.map((v, i) => [String(i), v])
      : Object.entries(components || {});

    for (const [k, rawVal] of entries) {
      if (excludeKey !== null && k === excludeKey) continue;
      if (rawVal === undefined || rawVal === null) continue;
      const str = String(rawVal).trim();
      if (str === '' || str === '.') continue;
      if (!isValidNonNegDecimalString(str)) {
        hasInvalid = true;
        continue;
      }
      const num = parseCleanDepthNum(str);
      if (Number.isFinite(num)) sum += num;
    }
    return {
      sum: Math.round(sum * 1000000) / 1000000,
      hasInvalid
    };
  }

  function computeAutoDpLength({ holeMD, components = {}, unitLabel = 'm' }) {
    const u = unitLabel ? ` ${unitLabel}` : '';
    const hMdNum = parseCleanDepthNum(holeMD);
    const { sum: otherSum, hasInvalid } = sumOtherStringComponents(components);

    if (!Number.isFinite(hMdNum) || hMdNum <= 0) {
      return {
        valid: !hasInvalid,
        hasHoleMD: false,
        exceedsHoleMD: false,
        excess: 0,
        otherSum,
        dpLength: '',
        display: '-',
        message: hasInvalid ? 'String component lengths must be non-negative numbers' : ''
      };
    }

    if (hasInvalid) {
      return {
        valid: false,
        hasHoleMD: true,
        exceedsHoleMD: false,
        excess: 0,
        otherSum,
        dpLength: '',
        display: '-',
        message: 'String component lengths must be non-negative numbers'
      };
    }

    const diff = Math.round((hMdNum - otherSum) * 1000000) / 1000000;
    if (diff < 0) {
      const excess = Math.round((otherSum - hMdNum) * 1000000) / 1000000;
      return {
        valid: false,
        hasHoleMD: true,
        exceedsHoleMD: true,
        excess,
        otherSum,
        dpLength: '',
        display: '-',
        message: `String components exceed Hole MD by ${fmtCleanDepthVal(excess)}${u}`
      };
    }

    const dpVal = diff === 0 ? 0 : diff;
    return {
      valid: true,
      hasHoleMD: true,
      exceedsHoleMD: false,
      excess: 0,
      otherSum,
      dpLength: dpVal,
      display: dpVal.toFixed(1),
      message: ''
    };
  }

  function guardStringComponentInput({
    field,
    candidateRaw,
    prevValidRaw = '',
    holeMD = '',
    components = {},
    unitLabel = 'm'
  }) {
    const rawStr = candidateRaw === undefined || candidateRaw === null ? '' : String(candidateRaw);
    const trimmed = rawStr.trim();
    const u = unitLabel ? ` ${unitLabel}` : '';

    if (trimmed !== rawStr && rawStr !== '') {
      if (trimmed === '' || !isValidNonNegDecimalString(trimmed)) {
        return {
          accepted: false,
          value: String(prevValidRaw ?? ''),
          reasonCode: 'INVALID_FORMAT',
          message: 'Enter numbers only (no negatives or letters)'
        };
      }
    }

    if (trimmed === '' || trimmed === '.') {
      return { accepted: true, value: trimmed, num: NaN };
    }

    if (!isValidNonNegDecimalString(trimmed)) {
      return {
        accepted: false,
        value: String(prevValidRaw ?? ''),
        reasonCode: 'INVALID_FORMAT',
        message: 'Enter a valid non-negative number'
      };
    }

    const candNum = parseCleanDepthNum(trimmed);
    const prevNum = parseCleanDepthNum(prevValidRaw);
    const hMdNum = parseCleanDepthNum(holeMD);

    if (Number.isFinite(hMdNum) && hMdNum > 0 && Number.isFinite(candNum)) {
      const { sum: otherExceptThis } = sumOtherStringComponents(components, field);
      const maxAllowed = Math.max(0, Math.round((hMdNum - otherExceptThis) * 1000000) / 1000000);
      const isDecreasing = Number.isFinite(prevNum) && candNum < prevNum;
      if (candNum > maxAllowed && !isDecreasing) {
        return {
          accepted: false,
          value: String(prevValidRaw ?? ''),
          reasonCode: 'EXCEEDS_HOLE_MD',
          maxAllowed,
          message: `Exceeds Hole MD (Max: ${fmtCleanDepthVal(maxAllowed)}${u})`
        };
      }
    }

    return { accepted: true, value: trimmed, num: candNum };
  }

  function validateStringComponents({ holeMD, components = {}, unitLabel = 'm' }) {
    return computeAutoDpLength({ holeMD, components, unitLabel });
  }

  // =========================================================================
  // SUBSEA WITH-RISER SINGLE SOURCE OF TRUTH (Water Depth, Air Gap, Riser)
  // =========================================================================
  function computeDerivedRiserLength({
    waterDepth = '',
    airGap = '',
    manualRiserLength = '',
    manualMode = false,
    unitLabel = 'm',
    diffThresholdM = 10
  }) {
    const wd = parseCleanDepthNum(waterDepth);
    const agTrim = airGap === undefined || airGap === null ? '' : String(airGap).trim();
    const ag = agTrim === '' ? 0 : parseCleanDepthNum(airGap);
    const hasWd = Number.isFinite(wd) && wd > 0;
    const hasValidAg = agTrim === '' || (Number.isFinite(ag) && ag >= 0);

    let autoValue = null;
    let autoDisplay = '';
    if (hasWd && hasValidAg) {
      autoValue = Math.round((wd + ag) * 1000000) / 1000000;
      autoDisplay = fmtCleanDepthVal(autoValue);
    }

    const isManual = !!manualMode;
    const manRaw = manualRiserLength === undefined || manualRiserLength === null ? '' : String(manualRiserLength).trim();
    const manNum = parseCleanDepthNum(manRaw);
    const effectiveValue = isManual
      ? (Number.isFinite(manNum) ? manNum : null)
      : autoValue;
    const effectiveDisplay = isManual ? manRaw : autoDisplay;

    let diffMeters = 0;
    let differsFromAuto = false;
    if (isManual && Number.isFinite(manNum) && autoValue !== null) {
      const diffDisplay = Math.abs(manNum - autoValue);
      diffMeters = unitLabel === 'ft' ? (diffDisplay / M_TO_FT) : diffDisplay;
      if (diffMeters > diffThresholdM + 1e-6) {
        differsFromAuto = true;
      }
    }

    return {
      manualMode: isManual,
      autoValue,
      autoDisplay,
      effectiveValue,
      effectiveDisplay,
      diffMeters,
      differsFromAuto,
      warningMessage: differsFromAuto ? 'Riser length differs from water depth + air gap' : ''
    };
  }

  function guardWithRiserElevationInput({ candidateRaw, prevValidRaw = '' }) {
    const rawStr = candidateRaw === undefined || candidateRaw === null ? '' : String(candidateRaw);
    const trimmed = rawStr.trim();
    if (trimmed !== rawStr && rawStr !== '') {
      if (trimmed === '' || !isValidNonNegDecimalString(trimmed)) {
        return {
          accepted: false,
          value: String(prevValidRaw ?? ''),
          message: 'Enter numbers only (no negatives or letters)'
        };
      }
    }
    if (trimmed === '' || trimmed === '.') {
      return { accepted: true, value: trimmed, num: NaN };
    }
    if (!isValidNonNegDecimalString(trimmed)) {
      return {
        accepted: false,
        value: String(prevValidRaw ?? ''),
        message: 'Enter numbers only (no negatives or letters)'
      };
    }
    return { accepted: true, value: trimmed, num: parseCleanDepthNum(trimmed) };
  }

  function migrateSubseaRiserInputs(inputs, { unitSystem = 'bbl/m', isSubseaWithRiser = true } = {}) {
    if (!inputs || typeof inputs !== 'object') return inputs;
    if (!isSubseaWithRiser) return inputs;

    const isFeet = unitSystem === 'bbl/ft';
    const scaleFromMeters = (mVal) => {
      const scaled = isFeet ? (mVal * M_TO_FT) : mVal;
      return Math.round(scaled * 100) / 100;
    };

    const hasOwnWd = inputs.waterDepth !== undefined && inputs.waterDepth !== null && String(inputs.waterDepth).trim() !== '';
    const hasOwnAg = inputs.airGap !== undefined && inputs.airGap !== null && String(inputs.airGap).trim() !== '';

    const legacyWd = parseFloat(inputs.waterDepth_m);
    const legacyAg = parseFloat(inputs.airGap_m);
    let migratedFromLegacy = false;

    if (!hasOwnWd && Number.isFinite(legacyWd) && legacyWd > 0) {
      inputs.waterDepth = scaleFromMeters(legacyWd);
      migratedFromLegacy = true;
    }
    if (!hasOwnAg && Number.isFinite(legacyAg) && legacyAg >= 0 && (migratedFromLegacy || inputs.airGap_m !== undefined)) {
      inputs.airGap = scaleFromMeters(legacyAg);
      migratedFromLegacy = true;
    }

    const wdNum = parseCleanDepthNum(inputs.waterDepth);
    const agStr = inputs.airGap === undefined || inputs.airGap === null ? '' : String(inputs.airGap).trim();
    const agNum = agStr === '' ? 0 : parseCleanDepthNum(agStr);
    const hasWd = Number.isFinite(wdNum) && wdNum > 0;
    const autoSum = (hasWd && Number.isFinite(agNum) && agNum >= 0) ? Math.round((wdNum + agNum) * 100) / 100 : null;

    const riserStr = inputs.riserLength === undefined || inputs.riserLength === null ? '' : String(inputs.riserLength).trim();
    const riserNum = parseCleanDepthNum(riserStr);
    const hasRiser = Number.isFinite(riserNum) && riserNum > 0;

    if (inputs.riserLengthManual === undefined) {
      if (hasRiser && autoSum !== null) {
        inputs.riserLengthManual = Math.abs(riserNum - autoSum) > 0.05;
      } else if (hasRiser && autoSum === null) {
        inputs.riserLengthManual = true;
      } else if (autoSum !== null) {
        inputs.riserLength = autoSum;
        inputs.riserLengthManual = false;
      } else {
        inputs.riserLengthManual = false;
      }
    } else if (!inputs.riserLengthManual && autoSum !== null) {
      inputs.riserLength = autoSum;
    }

    delete inputs.waterDepth_m;
    delete inputs.airGap_m;
    return inputs;
  }

  return {
    getIntersect,
    isJackupTopHole,
    isZeroShoeAllowedHole,
    isRiserlessSpudHole,
    isTopHoleSpud,
    shouldHideCasingCapacityCard,
    roundKmw,
    calculateVolumesAndStrokes,
    calculateMarineSegmentVolumes,
    solveMarineElevations,
    isValidNonNegDecimalString,
    parseCleanDepthNum,
    guardDepthInputChange,
    reconcileDepthsOnHoleChange,
    validateWellboreDepths,
    computeAutoDpLength,
    guardStringComponentInput,
    validateStringComponents,
    computeDerivedRiserLength,
    guardWithRiserElevationInput,
    migrateSubseaRiserInputs,
    validateWellControlInputs,
    computeSubseaRiserMargin,
    getPressureStatus,
    calculateKillSheet,
    generateStepDownSchedule
  };
}));
