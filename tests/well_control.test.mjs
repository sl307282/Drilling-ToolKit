import assert from 'node:assert';
import WellControlConfig from '../well_control_config.js';
import WellControlEngine from '../well_control_engine.js';
import UnitsEngine from '../units_engine.js';

console.log('====================================================');
console.log('   WELL CONTROL REGRESSION & VALIDATION TESTS       ');
console.log('====================================================\n');

// -----------------------------------------------------------------
// SECTION 9: BASELINE REGRESSION TEST
// -----------------------------------------------------------------
console.log('--- TEST 1: Section 9 Baseline Case Calculations ---');

const baselineInputs = {
  flowType: 'subsea',
  bopStatus: 'open',
  holeTVD: 12000,
  holeMD: 12000,
  shoeTVD: 10000,
  shoeMD: 10000,
  riserLength: 200,
  dcLength: 200,
  hwdpLength: 500,
  dpLength: 11300,
  spm: 60,
  casingSize: '20'
};

// Capacities as specified in Section 9 Baseline Case (in bbl/m)
const baselineRef = {
  capacities: {
    DC: 0.02522,
    HWDP: 0.02893,
    DP: 0.05692
  },
  openHoleAnnular: {
    DC: 168.302 / 200,      // ~0.84151 bbl/m (133.79 L/m)
    HWDP: 444.22 / 500,     // ~0.88844 bbl/m (141.25 L/m)
    DP: 1154.978 / 1300     // ~0.88844 bbl/m (141.25 L/m) -> Total OH = 1,767.50 bbl
  },
  casingAnnular: {
    DC: 156.35 / 158.987,
    HWDP: 163.81 / 158.987,
    DP: 10139.87 / 9800     // ~1.03468 bbl/m (164.50 L/m) -> Below BOP = 11,907.4 bbl
  },
  riserAnnular: 238.40 / 200, // ~1.1920 bbl/m (189.52 L/m) -> Total Annulus = 12,145.77 bbl
  chokeCapacity: 3.167 / 158.987,
  pumpOutput: 0.11756 // bbl/stk
};

// Calculate volumes & strokes (capacities already in bbl/m and bbl/stk)
const volResults = WellControlEngine.calculateVolumesAndStrokes(baselineInputs, baselineRef);

// Assert Volumes (±0.01 tolerance unless stated)
console.log(`String Volume: ${volResults.stringVolume.toFixed(2)} bbl (Expected: 662.71 bbl)`);
assert.ok(Math.abs(volResults.stringVolume - 662.71) <= 0.05, `String volume mismatch: ${volResults.stringVolume}`);

console.log(`Open Hole Volume: ${volResults.openHoleVolume.toFixed(2)} bbl (Expected: 1767.50 bbl)`);
assert.ok(Math.abs(volResults.openHoleVolume - 1767.50) <= 0.1, `Open hole volume mismatch: ${volResults.openHoleVolume}`);

console.log(`Annulus Below BOP: ${volResults.annularVolBelowBop.toFixed(1)} bbl (Expected: 11907.4 bbl)`);
assert.ok(Math.abs(volResults.annularVolBelowBop - 11907.4) <= 0.5, `Below BOP annulus mismatch: ${volResults.annularVolBelowBop}`);

console.log(`Riser Volume: ${volResults.riserVolume.toFixed(1)} bbl (Expected: 238.4 bbl)`);
assert.ok(Math.abs(volResults.riserVolume - 238.4) <= 0.5, `Riser volume mismatch: ${volResults.riserVolume}`);

console.log(`Total Annulus: ${volResults.annularVolume.toFixed(2)} bbl (Expected: 12145.77 bbl)`);
assert.ok(Math.abs(volResults.annularVolume - 12145.77) <= 0.5, `Total annulus mismatch: ${volResults.annularVolume}`);

console.log(`Total System Volume: ${volResults.totalSystemVolume.toFixed(2)} bbl (Expected: 12808.48 bbl)`);
assert.ok(Math.abs(volResults.totalSystemVolume - 12808.48) <= 0.5, `Total system mismatch: ${volResults.totalSystemVolume}`);

// Assert Strokes & Times
console.log(`Surface-to-Bit Strokes: ${Math.round(volResults.surfaceToBitStrokes)} stks (${volResults.surfaceToBitTimeMin.toFixed(1)} min @ 60 SPM)`);
assert.strictEqual(Math.round(volResults.surfaceToBitStrokes), 5637, `Surface-to-bit strokes expected 5637, got ${Math.round(volResults.surfaceToBitStrokes)}`);
assert.strictEqual(volResults.surfaceToBitTimeMin.toFixed(1), '94.0', `Surface-to-bit time expected 94.0 min, got ${volResults.surfaceToBitTimeMin.toFixed(1)}`);

console.log(`Bit-to-Shoe Strokes: ${Math.round(volResults.bitToShoeStrokes)} stks (Expected: 15035 stks)`);
assert.strictEqual(Math.round(volResults.bitToShoeStrokes), 15035, `Bit-to-shoe strokes expected 15035, got ${Math.round(volResults.bitToShoeStrokes)}`);

console.log(`Total Cycle Strokes: ${Math.round(volResults.totalCycleStrokes)} stks (Expected: 108953 stks)`);
assert.strictEqual(Math.round(volResults.totalCycleStrokes), 108953, `Total cycle strokes expected 108953, got ${Math.round(volResults.totalCycleStrokes)}`);

console.log(`Bottoms-Up Strokes: ${Math.round(volResults.bottomsUpStrokes)} stks (Expected: ~103315 stks)`);
assert.ok(Math.abs(Math.round(volResults.bottomsUpStrokes) - 103315) <= 5, `Bottoms-up strokes expected ~103315, got ${Math.round(volResults.bottomsUpStrokes)}`);

console.log(`Riser Displacement: ${Math.round(volResults.riserDisplacementStrokes)} stks (Expected: 2028 stks)`);
assert.strictEqual(Math.round(volResults.riserDisplacementStrokes), 2028, `Riser displacement expected 2028, got ${Math.round(volResults.riserDisplacementStrokes)}`);

// Kill inputs: MW 9.40, LOT EMW 10.00, KRP 23, CLF 140, SIDP 250, SICP 222
const killInputs = {
  ...baselineInputs,
  omw: 9.40,
  lotEmw: 10.00,
  krp: 23,
  clf: 140,
  sidp: 250,
  sicp: 222,
  surfaceToBitStrokes: volResults.surfaceToBitStrokes,
  stringVolume: volResults.stringVolume,
  annularVolume: volResults.annularVolume
};

const killResults = WellControlEngine.calculateKillSheet(killInputs);

console.log(`KMW Exact: ${killResults.kmwExact.toFixed(3)} ppg (Expected: 9.522 ppg)`);
assert.strictEqual(killResults.kmwExact.toFixed(3), '9.522', `KMW exact mismatch: ${killResults.kmwExact}`);

console.log(`KMW Used: ${killResults.kmwUsed.toFixed(2)} ppg (Expected: 9.60 ppg)`);
assert.strictEqual(killResults.kmwUsed.toFixed(2), '9.60', `KMW used mismatch: ${killResults.kmwUsed}`);

console.log(`Extra Overbalance: ${Math.round(killResults.extraOverbalancePsi)} psi (Expected: ~159 psi)`);
assert.ok(Math.abs(killResults.extraOverbalancePsi - 159.45) <= 1.0, `Extra overbalance mismatch: ${killResults.extraOverbalancePsi}`);

console.log(`ICP: ${killResults.icp} psi (Expected: 273 psi)`);
assert.strictEqual(killResults.icp, 273, `ICP expected 273, got ${killResults.icp}`);

console.log(`FCP: ${killResults.fcp.toFixed(1)} psi (Expected: 23.5 psi)`);
assert.strictEqual(killResults.fcp.toFixed(1), '23.5', `FCP expected 23.5, got ${killResults.fcp.toFixed(1)}`);

console.log(`Pressure Drop / 100 Stks: ${killResults.pressDrop100.toFixed(1)} psi (Expected: 4.4 psi)`);
assert.strictEqual(killResults.pressDrop100.toFixed(1), '4.4', `Pressure drop expected 4.4, got ${killResults.pressDrop100.toFixed(1)}`);

console.log(`MAASP: ${killResults.maasp.toFixed(2)} psi (Expected: 1023.62 psi)`);
assert.strictEqual(killResults.maasp.toFixed(2), '1023.62', `MAASP expected 1023.62, got ${killResults.maasp.toFixed(2)}`);

console.log(`Dynamic MAASP: ${killResults.dynMaasp.toFixed(2)} psi (Expected: 883.62 psi)`);
assert.strictEqual(killResults.dynMaasp.toFixed(2), '883.62', `Dynamic MAASP expected 883.62, got ${killResults.dynMaasp.toFixed(2)}`);

console.log(`Initial Dynamic SICP: ${killResults.dynSicp} psi (Expected: 82 psi)`);
assert.strictEqual(killResults.dynSicp, 82, `Initial dynamic SICP expected 82, got ${killResults.dynSicp}`);

console.log(`MAASP After Kill (rounded): ${killResults.maaspAfterKillRounded.toFixed(2)} psi (Expected: 682.41 psi)`);
assert.strictEqual(killResults.maaspAfterKillRounded.toFixed(2), '682.41', `MAASP after kill (rounded) expected 682.41, got ${killResults.maaspAfterKillRounded.toFixed(2)}`);

console.log(`MAASP After Kill (exact): ${killResults.maaspAfterKillExact.toFixed(2)} psi (Expected: ~815.29 psi)`);
assert.ok(Math.abs(killResults.maaspAfterKillExact - 815.29) <= 0.05, `MAASP after kill (exact) expected ~815.29, got ${killResults.maaspAfterKillExact.toFixed(2)}`);

console.log(`Barite: ${killResults.baritePer100Bbl.toFixed(2)} sk/100 bbl (Expected: 11.22 sk/100 bbl)`);
assert.strictEqual(killResults.baritePer100Bbl.toFixed(2), '11.22', `Barite sacks expected 11.22, got ${killResults.baritePer100Bbl.toFixed(2)}`);

console.log('PASSED: Baseline calculations match Section 9 specifications exactly!\n');

// -----------------------------------------------------------------
// TEST 2: VALIDATION RULES ON BASELINE CASE
// -----------------------------------------------------------------
console.log('--- TEST 2: Baseline Case Validation Rules ---');
const validationAlerts = WellControlEngine.validateWellControlInputs({
  ...killInputs,
  pumpOutput: 0.11756
});

const errors = validationAlerts.filter(a => a.severity === 'ERROR');
const warnings = validationAlerts.filter(a => a.severity === 'WARNING');

console.log(`Errors count: ${errors.length} (Expected: 0)`);
assert.strictEqual(errors.length, 0, 'Baseline case should have 0 ERRORs');

console.log(`Warnings count: ${warnings.length}`);
warnings.forEach(w => console.log(`  - [${w.field}] ${w.message}`));

assert.ok(warnings.some(w => w.field === 'sicp' && w.message.includes('SICP is lower than SIDP')), 'Expected SICP < SIDP warning');
assert.ok(warnings.some(w => w.field === 'holeTVD' && w.message.includes('Unusually deep well')), 'Expected TVD > 10,000m warning');
assert.ok(warnings.some(w => w.field === 'shoeTVD' && w.message.includes('20" casing shoe')), 'Expected 20" casing shoe at 10,000m warning');
assert.ok(warnings.some(w => w.field === 'krp' && w.message.includes('KRP seems unusually low')), 'Expected KRP < 100 psi warning');

console.log('PASSED: Baseline validation rules correctly trigger all 4 warnings and 0 errors!\n');

// -----------------------------------------------------------------
// TEST 3: VALIDATION ERROR CONDITIONS
// -----------------------------------------------------------------
console.log('--- TEST 3: Validation Error Conditions ---');

// Error 1: Shoe TVD > Hole TVD
const err1Alerts = WellControlEngine.validateWellControlInputs({
  ...killInputs,
  holeTVD: 5000,
  shoeTVD: 6000
});
assert.ok(err1Alerts.some(a => a.severity === 'ERROR' && a.field === 'shoeTVD'), 'Expected Shoe TVD > Hole TVD ERROR');

// Error 2: KMW >= LOT EMW
const err2Alerts = WellControlEngine.validateWellControlInputs({
  ...killInputs,
  omw: 9.40,
  sidp: 800, // will push KMW >= 10.00
  lotEmw: 10.00,
  holeTVD: 5000
});
assert.ok(err2Alerts.some(a => a.severity === 'ERROR' && a.field === 'lotEmw'), 'Expected KMW >= LOT EMW ERROR');

// Error 3: MAASP < 0 (OMW > LOT EMW)
const err3Alerts = WellControlEngine.validateWellControlInputs({
  ...killInputs,
  omw: 10.50,
  lotEmw: 10.00
});
assert.ok(err3Alerts.some(a => a.severity === 'ERROR' && a.field === 'omw'), 'Expected MAASP < 0 ERROR');

console.log('PASSED: All ERROR conditions properly detected and block calculation!\n');

// -----------------------------------------------------------------
// TEST 4: UNIT ROUND-TRIP FIDELITY (< 1e-6 error)
// -----------------------------------------------------------------
console.log('--- TEST 4: Unit Round-Trip Fidelity (< 1e-6 error) ---');

// m <-> ft
const testDepthM = 12000.0;
const depthFt = UnitsEngine.convert('length', testDepthM, 'm', 'ft');
const depthMRoundTrip = UnitsEngine.convert('length', depthFt, 'ft', 'm');
const depthRelError = Math.abs(depthMRoundTrip - testDepthM) / testDepthM;
console.log(`m <-> ft error: ${depthRelError.toExponential(2)}`);
assert.ok(depthRelError < 1e-6, `Length round-trip error too high: ${depthRelError}`);

// psi <-> bar
const testPressurePsi = 273.0;
const pressBar = UnitsEngine.convert('pressure', testPressurePsi, 'psi', 'bar');
const pressPsiRoundTrip = UnitsEngine.convert('pressure', pressBar, 'bar', 'psi');
const pressRelError = Math.abs(pressPsiRoundTrip - testPressurePsi) / testPressurePsi;
console.log(`psi <-> bar error: ${pressRelError.toExponential(2)}`);
assert.ok(pressRelError < 1e-6, `Pressure round-trip error too high: ${pressRelError}`);

// ppg <-> SG
const testDensityPpg = 9.40;
const densitySg = UnitsEngine.convert('density', testDensityPpg, 'ppg', 'sg');
const densityPpgRoundTrip = UnitsEngine.convert('density', densitySg, 'sg', 'ppg');
const densityRelError = Math.abs(densityPpgRoundTrip - testDensityPpg) / testDensityPpg;
console.log(`ppg <-> SG error: ${densityRelError.toExponential(2)}`);
assert.ok(densityRelError < 1e-6, `Density round-trip error too high: ${densityRelError}`);

console.log('PASSED: Unit round-trip precision is within < 1e-6 error!\n');

// -----------------------------------------------------------------
// TEST 5: STEP-DOWN SCHEDULE ROW VERIFICATION
// -----------------------------------------------------------------
console.log('--- TEST 5: Step-Down Schedule Row Verification ---');

const schedule = WellControlEngine.generateStepDownSchedule({
  method: 'wait_weight',
  strokes: volResults.surfaceToBitStrokes,
  icp: killResults.icp,
  fcp: killResults.fcp,
  sicp: killInputs.sicp,
  spm: 60,
  stepInterval: 100,
  maasp: killResults.maasp
});

assert.ok(schedule.length > 0, 'Schedule must contain rows');

// Row 0 = 273 psi
const row0 = schedule.find(r => r.strokes === 0);
console.log(`Row 0 strokes: ${row0.strokes}, pressure: ${Math.round(row0.drillPipePressure)} psi (Expected: 273 psi)`);
assert.strictEqual(Math.round(row0.drillPipePressure), 273, 'Row 0 must be 273 psi');

// Row 100 = 269 psi
const row100 = schedule.find(r => r.strokes === 100);
console.log(`Row 100 strokes: ${row100.strokes}, pressure: ${Math.round(row100.drillPipePressure)} psi (Expected: 269 psi)`);
assert.strictEqual(Math.round(row100.drillPipePressure), 269, 'Row 100 must be 269 psi');

// Row 200 = 264 psi
const row200 = schedule.find(r => r.strokes === 200);
console.log(`Row 200 strokes: ${row200.strokes}, pressure: ${Math.round(row200.drillPipePressure)} psi (Expected: 264 psi)`);
assert.strictEqual(Math.round(row200.drillPipePressure), 264, 'Row 200 must be 264 psi');

// Last row = 5637 stks = FCP = 23.5 psi
const lastRow = schedule[schedule.length - 1];
console.log(`Last row strokes: ${lastRow.strokes}, pressure: ${lastRow.drillPipePressure.toFixed(1)} psi (Expected: 23.5 psi)`);
assert.strictEqual(lastRow.strokes, 5637, 'Last row strokes must be 5637');
assert.strictEqual(lastRow.drillPipePressure.toFixed(1), '23.5', 'Last row pressure must be 23.5 psi');

console.log('PASSED: Step-down schedule rows match exact specification!\n');

// -----------------------------------------------------------------
// TEST 6: KICK CLASSIFICATION & KICK TOLERANCE
// -----------------------------------------------------------------
console.log('--- TEST 6: Kick Classification & Kick Tolerance ---');

// Gas kick scenario: 20 bbl pit gain with 0.05 bbl/ft annular cap, SIDP 250, SICP 390 (SICP > SIDP)
const kickCase1 = WellControlEngine.calculateKillSheet({
  ...killInputs,
  sidp: 250,
  sicp: 390,
  pitGain: 20,
  bottomAnnularCapacityBblPerFt: 0.05
});

console.log(`Influx height: ${kickCase1.influxHeightFt.toFixed(1)} ft`);
console.log(`Influx gradient: ${kickCase1.influxGradientPsiFt.toFixed(3)} psi/ft`);
console.log(`Influx classification: ${kickCase1.influxClassification}`);
assert.ok(kickCase1.influxClassification.includes('Gas influx'), 'Should classify low gradient as gas influx');

// Kick tolerance
console.log(`Kick tolerance: ${kickCase1.kickToleranceBbl.toFixed(1)} bbl`);
assert.ok(kickCase1.kickToleranceBbl > 0, 'Kick tolerance must be positive');

console.log('PASSED: Kick classification and tolerance verified!\n');

// -----------------------------------------------------------------
// TEST 7: SECTION 9 SURFACE BASELINE CASE (LAND, 17-1/2" hole)
// -----------------------------------------------------------------
console.log('--- TEST 7: Section 9 Surface Baseline Case (LAND) ---');

const surfaceBaselineInputs = {
  rigType: 'LAND',
  flowType: 'surface',
  bopStatus: 'open',
  holeTVD: 12000,
  holeMD: 12000,
  shoeTVD: 10000,
  shoeMD: 10000,
  dcLength: 200,
  hwdpLength: 500,
  dpLength: 11300,
  spm: 60,
  casingSize: '20'
};

const surfaceBaselineRef = {
  capacities: {
    DC: 0.02522,
    HWDP: 0.02893,
    DP: 0.05692
  },
  openHoleAnnular: {
    DC: 0.84152,
    HWDP: 0.88844,
    DP: 0.88844
  },
  casingAnnular: {
    DP: 1.03468
  },
  pumpOutput: 0.11756
};

const surfaceVolResults = WellControlEngine.calculateVolumesAndStrokes(surfaceBaselineInputs, surfaceBaselineRef);

// Volumes (±0.01 tolerance)
console.log(`Surface String Volume: ${surfaceVolResults.stringVolume.toFixed(2)} bbl (Expected: 662.71 bbl)`);
assert.ok(Math.abs(surfaceVolResults.stringVolume - 662.71) <= 0.05, `String volume mismatch: ${surfaceVolResults.stringVolume}`);

console.log(`Surface Open Hole Volume: ${surfaceVolResults.openHoleVolume.toFixed(2)} bbl (Expected: 1767.50 bbl)`);
assert.ok(Math.abs(surfaceVolResults.openHoleVolume - 1767.50) <= 0.1, `Open hole volume mismatch: ${surfaceVolResults.openHoleVolume}`);

console.log(`Surface Annulus Volume: ${surfaceVolResults.annularVolume.toFixed(2)} bbl (Expected: 12114.30 bbl)`);
assert.ok(Math.abs(surfaceVolResults.annularVolume - 12114.30) <= 0.5, `Annular volume mismatch: ${surfaceVolResults.annularVolume}`);

console.log(`Surface Total System Volume: ${surfaceVolResults.totalSystemVolume.toFixed(2)} bbl (Expected: 12777.00 bbl)`);
assert.ok(Math.abs(surfaceVolResults.totalSystemVolume - 12777.00) <= 0.5, `Total system mismatch: ${surfaceVolResults.totalSystemVolume}`);

// Strokes & Times
console.log(`Surface-to-Bit Strokes: ${Math.round(surfaceVolResults.surfaceToBitStrokes)} (Expected: 5637)`);
assert.strictEqual(Math.round(surfaceVolResults.surfaceToBitStrokes), 5637);
assert.strictEqual(surfaceVolResults.surfaceToBitTimeMin.toFixed(1), '94.0');

console.log(`Bit-to-Shoe Strokes: ${Math.round(surfaceVolResults.bitToShoeStrokes)} (Expected: 15035)`);
assert.strictEqual(Math.round(surfaceVolResults.bitToShoeStrokes), 15035);
assert.strictEqual(surfaceVolResults.bitToShoeTimeMin.toFixed(1), '250.6');

console.log(`Shoe-to-Surface Strokes: ${Math.round(surfaceVolResults.shoeToSurfaceStrokes)} (Expected: 88013)`);
assert.strictEqual(Math.round(surfaceVolResults.shoeToSurfaceStrokes), 88013);

console.log(`Bottoms-Up Strokes: ${Math.round(surfaceVolResults.bottomsUpStrokes)} (Expected: 103048)`);
assert.strictEqual(Math.round(surfaceVolResults.bottomsUpStrokes), 103048);
assert.strictEqual(surfaceVolResults.bottomsUpTimeMin.toFixed(1), '1717.5');

console.log(`Total Cycle Strokes: ${Math.round(surfaceVolResults.totalCycleStrokes)} (Expected: 108685)`);
assert.strictEqual(Math.round(surfaceVolResults.totalCycleStrokes), 108685);
assert.strictEqual(surfaceVolResults.totalCycleTimeMin.toFixed(1), '1811.4');

// Surface Kill Sheet
const surfaceKillInputs = {
  ...surfaceBaselineInputs,
  omw: 9.40,
  lotEmw: 10.00,
  krp: 23,
  sidp: 250,
  sicp: 222,
  surfaceToBitStrokes: surfaceVolResults.surfaceToBitStrokes,
  stringVolume: surfaceVolResults.stringVolume,
  annularVolume: surfaceVolResults.annularVolume,
  pumpOutput: 0.11756
};

const surfaceKillResults = WellControlEngine.calculateKillSheet(surfaceKillInputs);

console.log(`Surface KMW Exact: ${surfaceKillResults.kmwExact.toFixed(3)} ppg (Expected: 9.522 ppg)`);
assert.strictEqual(surfaceKillResults.kmwExact.toFixed(3), '9.522');

console.log(`Surface KMW Used: ${surfaceKillResults.kmwUsed.toFixed(2)} ppg (Expected: 9.60 ppg)`);
assert.strictEqual(surfaceKillResults.kmwUsed.toFixed(2), '9.60');

console.log(`Surface ICP: ${surfaceKillResults.icp} psi (Expected: 273 psi)`);
assert.strictEqual(surfaceKillResults.icp, 273);

console.log(`Surface FCP: ${surfaceKillResults.fcp.toFixed(1)} psi (Expected: 23.5 psi)`);
assert.strictEqual(surfaceKillResults.fcp.toFixed(1), '23.5');

console.log(`Surface Press Drop / 100 Stks: ${surfaceKillResults.pressDrop100.toFixed(1)} psi (Expected: 4.4 psi)`);
assert.strictEqual(surfaceKillResults.pressDrop100.toFixed(1), '4.4');

console.log(`Surface Initial Choke: ${surfaceKillResults.dynSicp} psi (Expected: 222 psi)`);
assert.strictEqual(surfaceKillResults.dynSicp, 222);

console.log(`Surface MAASP: ${surfaceKillResults.maasp.toFixed(2)} psi (Expected: 1023.62 psi)`);
assert.strictEqual(surfaceKillResults.maasp.toFixed(2), '1023.62');

console.log(`Surface Dynamic MAASP: ${surfaceKillResults.dynMaasp.toFixed(2)} psi (Expected: 1023.62 psi)`);
assert.strictEqual(surfaceKillResults.dynMaasp.toFixed(2), '1023.62');

console.log(`Surface MAASP After Kill (rounded): ${surfaceKillResults.maaspAfterKillRounded.toFixed(2)} psi (Expected: 682.41 psi)`);
assert.strictEqual(surfaceKillResults.maaspAfterKillRounded.toFixed(2), '682.41');

console.log(`Surface MAASP After Kill (exact): ${surfaceKillResults.maaspAfterKillExact.toFixed(2)} psi (Expected: ~815.29 psi)`);
assert.ok(Math.abs(surfaceKillResults.maaspAfterKillExact - 815.29) <= 0.05);

console.log(`Surface Extra Overbalance: ${Math.round(surfaceKillResults.extraOverbalancePsi)} psi (Expected: ~159 psi)`);
assert.ok(Math.abs(surfaceKillResults.extraOverbalancePsi - 159.45) <= 1.0);

console.log(`Surface Barite: ${surfaceKillResults.baritePer100Bbl.toFixed(2)} sk/100 bbl (Expected: 11.22 sk/100 bbl)`);
assert.strictEqual(surfaceKillResults.baritePer100Bbl.toFixed(2), '11.22');

console.log(`Surface Total Barite: ${Math.round(surfaceKillResults.totalBariteSacks)} sk (Expected: ~1434 sk)`);
assert.ok(Math.abs(surfaceKillResults.totalBariteSacks - 1434) <= 2);

// Surface Validation (4 warnings, 0 errors)
const surfaceAlerts = WellControlEngine.validateWellControlInputs(surfaceKillInputs);
const surfErrors = surfaceAlerts.filter(a => a.severity === 'ERROR');
const surfWarnings = surfaceAlerts.filter(a => a.severity === 'WARNING');

console.log(`Surface Errors: ${surfErrors.length} (Expected: 0)`);
assert.strictEqual(surfErrors.length, 0);

console.log(`Surface Warnings: ${surfWarnings.length} (Expected: 4)`);
assert.ok(surfWarnings.some(w => w.field === 'sicp' && w.message.includes('SICP is lower than SIDP')));
assert.ok(surfWarnings.some(w => w.field === 'holeTVD' && (w.message.includes('9,000') || w.message.includes('deep'))));
assert.ok(surfWarnings.some(w => w.field === 'shoeTVD' && w.message.includes('20" casing shoe')));
assert.ok(surfWarnings.some(w => w.field === 'krp' && w.message.includes('KRP seems unusually low')));

console.log('PASSED: Surface Baseline Case matches Section 9 specifications exactly!\n');

// -----------------------------------------------------------------
// TEST 8: JACKUP GATING & MARINE ELEVATION TESTS
// -----------------------------------------------------------------
console.log('--- TEST 8: Jackup Gating & Marine Elevation Tests ---');

// Case 1: JACKUP + 36" hole, Air Gap 30m, Water Depth 100m, Shoe 10,000m -> Valid, Depth below mudline = 9,870m
const jackup36Valid = {
  rigType: 'JACKUP',
  holeSize: 36,
  holeTVD: 10500,
  holeMD: 10500,
  shoeTVD: 10000,
  shoeMD: 10000,
  airGap: 30,
  waterDepth: 100,
  omw: 9.0,
  lotEmw: 11.0,
  krp: 200,
  sidp: 200,
  sicp: 300,
  pumpOutput: 0.1
};
const j36Alerts = WellControlEngine.validateWellControlInputs(jackup36Valid);
assert.strictEqual(j36Alerts.filter(a => a.severity === 'ERROR').length, 0, 'Jackup 36" valid inputs should have 0 errors');
const depthBelowMudline = jackup36Valid.shoeTVD - jackup36Valid.airGap - jackup36Valid.waterDepth;
assert.strictEqual(depthBelowMudline, 9870, 'Depth below mudline should be 9870 m');

// Case 2: JACKUP + 36" hole, Shoe TVD 100m <= mudline (130m) -> ERROR
const jackup36ShoeAboveMudline = {
  ...jackup36Valid,
  shoeTVD: 100
};
const j36Err1 = WellControlEngine.validateWellControlInputs(jackup36ShoeAboveMudline);
assert.ok(j36Err1.some(a => a.severity === 'ERROR' && a.field === 'shoeTVD'), 'Expected shoe TVD <= mudline ERROR');

// Case 3: JACKUP + 36" hole, blank / 0 Water Depth -> ERROR
const jackup36BlankWater = {
  ...jackup36Valid,
  waterDepth: 0
};
const j36Err2 = WellControlEngine.validateWellControlInputs(jackup36BlankWater);
assert.ok(j36Err2.some(a => a.severity === 'ERROR' && a.field === 'waterDepth'), 'Expected blank water depth ERROR');

// Case 4: JACKUP + 17-1/2" hole -> Marine elevations ignored/hidden
const jackup17 = {
  rigType: 'JACKUP',
  holeSize: 17.5,
  holeTVD: 10500,
  shoeTVD: 10000,
  airGap: null,
  waterDepth: null,
  omw: 9.0,
  lotEmw: 11.0,
  krp: 200,
  sidp: 200,
  sicp: 300,
  pumpOutput: 0.1
};
const j17Alerts = WellControlEngine.validateWellControlInputs(jackup17);
assert.strictEqual(j17Alerts.filter(a => a.severity === 'ERROR').length, 0, 'Jackup < 36" should not require marine elevations');

// Case 5: Custom 30" (top-hole >= 30") vs Custom 26" (< 30")
assert.ok(30 >= WellControlConfig.JACKUP_MARINE_ELEVATION_MIN_HOLE_IN, 'Custom 30" >= 30"');
assert.ok(26 < WellControlConfig.JACKUP_MARINE_ELEVATION_MIN_HOLE_IN, 'Custom 26" < 30"');
const j30BlankWater = WellControlEngine.validateWellControlInputs({
  ...jackup36Valid,
  holeSize: 30,
  waterDepth: 0
});
assert.ok(j30BlankWater.some(a => a.severity === 'ERROR' && a.field === 'waterDepth'), 'Jackup 30" must require Water Depth');

console.log('PASSED: Jackup gating rules and marine elevation logic verified!\n');

// -----------------------------------------------------------------
// TEST 9: SUBSEA RISERLESS CALCULATIONS & ACCEPTANCE CHECKS
// -----------------------------------------------------------------
console.log('--- TEST 9: Subsea Riserless Calculations & Acceptance Checks ---');

// 9.1 Config & Hole Options Verification
const subseaCfg = WellControlConfig.SUBSEA_HOLE_CONFIGS;
assert.ok(subseaCfg, 'WellControlConfig.SUBSEA_HOLE_CONFIGS must exist');
assert.ok(subseaCfg.riserless, 'SUBSEA_HOLE_CONFIGS.riserless must exist');
assert.ok(subseaCfg.risered, 'SUBSEA_HOLE_CONFIGS.risered must exist');

const riserlessVals = subseaCfg.riserless.map(c => c.val);
assert.deepStrictEqual(riserlessVals, ['42', '36', '26', 'custom_riserless'], 'Riserless section must contain 42", 36", 26", and custom_riserless');

const riseredVals = subseaCfg.risered.map(c => c.val);
assert.deepStrictEqual(riseredVals, ['17.5', '12.25', '8.5', 'custom_riser'], 'Riser section must contain 17 1/2", 12 1/4", 8 1/2", and custom_riser');

// 26" must be ONLY in riserless
assert.ok(riserlessVals.includes('26'), '26" must be in Riserless');
assert.ok(!riseredVals.includes('26'), '26" must NOT be in Risered');

// Check conductor casing defaults: 26" -> 30", 36" -> 30", 42" -> 36"
const cfg26 = WellControlConfig.getSubseaHoleConfig('26', 'riserless');
assert.strictEqual(cfg26.conductorCasingOD, 30, '26" hole conductor casing OD must be 30"');
assert.strictEqual(cfg26.hasRiser, false, '26" hole hasRiser must be false');

const cfg36 = WellControlConfig.getSubseaHoleConfig('36', 'riserless');
assert.strictEqual(cfg36.conductorCasingOD, 30, '36" hole conductor casing OD must be 30"');
assert.strictEqual(cfg36.hasRiser, false, '36" hole hasRiser must be false');

const cfg42 = WellControlConfig.getSubseaHoleConfig('42', 'riserless');
assert.strictEqual(cfg42.conductorCasingOD, 36, '42" hole conductor casing OD must be 36"');
assert.strictEqual(cfg42.hasRiser, false, '42" hole hasRiser must be false');

console.log('PASSED: Subsea hole configuration and defaults verified!');

// 9.2 Capacity Presets & Formula Verification for 42", 36", and Custom Riserless
const ohPresets = WellControlConfig.ANNULAR_PRESETS_BBL_M.openHole;
assert.ok(ohPresets['42'], '42" open hole presets must exist');
assert.strictEqual(ohPresets['42']['6-1/2_DC'], 5.4487, '42" OH DC 1 (6-1/2") preset must be 5.4487 bbl/m');
assert.strictEqual(ohPresets['42']['5_HWDP'], 5.5739, '42" OH HWDP (5") preset must be 5.5739 bbl/m');
assert.strictEqual(ohPresets['42']['5_DP'], 5.5739, '42" OH DP 1 (5") preset must be 5.5739 bbl/m');

assert.ok(ohPresets['36'], '36" open hole presets must exist');
assert.strictEqual(ohPresets['36']['6-1/2_DC'], 3.9562, '36" OH DC 1 (6-1/2") preset must be 3.9562 bbl/m');
assert.strictEqual(ohPresets['36']['5_HWDP'], 4.0814, '36" OH HWDP (5") preset must be 4.0814 bbl/m');
assert.strictEqual(ohPresets['36']['5_DP'], 4.0814, '36" OH DP 1 (5") preset must be 4.0814 bbl/m');

// Safe fallback formula: (Hole_ID² - Pipe_OD²) / 1029.4 * 3.28084
const customHoleFormulaBblM = (hOD, pOD) => ((hOD * hOD - pOD * pOD) / 1029.4) * 3.28084;
const custom20_5 = customHoleFormulaBblM(20, 5);
assert.ok(Math.abs(custom20_5 - 1.1950) < 0.01, 'Custom 20" hole with 5" pipe matches custom formula (~1.195 bbl/m)');

// Test engine fallback when reference annular capacities are completely omitted or undefined
const fallbackInputs42 = {
  flowType: 'subsea',
  hasRiser: false,
  sectionType: 'riserless',
  selectedHoleSize: '42',
  holeOD: 42,
  casingOD: 36,
  casingID: 34,
  holeMD: 500,
  holeTVD: 500,
  shoeMD: 200,
  shoeTVD: 200,
  dcLength: 100,
  hwdpLength: 50,
  dpLength: 350,
  riserLength: undefined, // omitted/undefined
  waterDepth: null,       // omitted/null
  airGap: undefined,      // omitted/undefined
  chokeLength: null,      // omitted/null
  pumpOutput: 0.12,
  spm: 60
};

// Calculate with EMPTY ref (testing safe fallback)
const fallbackRes42 = WellControlEngine.calculateVolumesAndStrokes(fallbackInputs42, {});
assert.ok(!isNaN(fallbackRes42.openHoleVolume) && fallbackRes42.openHoleVolume > 0, '42" OH volume must calculate with fallback');
assert.ok(!isNaN(fallbackRes42.annularVolume) && fallbackRes42.annularVolume > 0, '42" Annular volume must calculate with fallback');
assert.ok(!isNaN(fallbackRes42.totalSystemVolume) && fallbackRes42.totalSystemVolume > 0, '42" Total system volume must calculate with fallback');
assert.ok(!isNaN(fallbackRes42.surfaceToBitStrokes) && fallbackRes42.surfaceToBitStrokes > 0, '42" Surface to bit strokes must be valid');
assert.ok(!isNaN(fallbackRes42.bitToShoeStrokes) && fallbackRes42.bitToShoeStrokes > 0, '42" Bit to shoe strokes must be valid');
assert.ok(!isNaN(fallbackRes42.bottomsUpStrokes) && fallbackRes42.bottomsUpStrokes > 0, '42" Bottoms-up strokes must be valid');
assert.ok(!isNaN(fallbackRes42.totalCycleStrokes) && fallbackRes42.totalCycleStrokes > 0, '42" Total cycle strokes must be valid');
assert.strictEqual(fallbackRes42.riserVolume, 0, '42" Riser volume must be 0');
assert.strictEqual(fallbackRes42.chokeVolume, 0, '42" Choke volume must be 0');
assert.strictEqual(fallbackRes42.strokesToBop, 0, '42" Strokes to BOP must be 0');

// Same for 36"
const fallbackInputs36 = {
  ...fallbackInputs42,
  selectedHoleSize: '36',
  holeOD: 36,
  casingOD: 30,
  casingID: 28
};
const fallbackRes36 = WellControlEngine.calculateVolumesAndStrokes(fallbackInputs36, {});
assert.ok(!isNaN(fallbackRes36.openHoleVolume) && fallbackRes36.openHoleVolume > 0, '36" OH volume must calculate with fallback');
assert.ok(!isNaN(fallbackRes36.totalCycleStrokes) && fallbackRes36.totalCycleStrokes > 0, '36" Total cycle strokes must be valid');

console.log('PASSED: Annular capacity presets, custom formula fallbacks, and omitted riserless inputs verified for 42" and 36"!');

// 9.3 Engine Riserless Volume and Stroke Calculations
const riserlessEngineInputs = {
  flowType: 'subsea',
  hasRiser: false,
  sectionType: 'riserless',
  holeMD: 3000,
  holeTVD: 3000,
  shoeMD: 1000,
  shoeTVD: 1000,
  riserLength: 500, // passed but engine MUST force to 0
  chokeLength: 500, // passed but engine MUST force to 0
  bopStatus: 'closed', // passed but engine MUST force to 'open'
  dcLength: 200,
  hwdpLength: 100,
  dpLength: 2700,
  pumpOutput: 0.11756,
  spm: 60
};

const riserlessEngineRef = {
  pumpOutput: 0.11756,
  capacities: {
    DC: 3.86,
    HWDP: 9.15,
    DP: 9.15
  },
  openHoleAnnular: {
    DC: 321.90,
    HWDP: 328.71,
    DP: 329.10
  },
  casingAnnular: {
    DC: 375.59,
    HWDP: 383.05,
    DP: 383.70
  },
  riserAnnular: 189.52,
  chokeCapacity: 3.167
};

const riserlessRes = WellControlEngine.calculateVolumesAndStrokes(riserlessEngineInputs, riserlessEngineRef);

assert.strictEqual(riserlessRes.hasRiser, false, 'hasRiser must be false');
assert.strictEqual(riserlessRes.sectionType, 'riserless', 'sectionType must be riserless');
assert.strictEqual(riserlessRes.riserVolume, 0, 'Riser volume must be 0 in riserless mode');
assert.strictEqual(riserlessRes.chokeVolume, 0, 'Choke volume must be 0 in riserless mode');
assert.strictEqual(riserlessRes.strokesToBop, 0, 'Strokes to BOP must be 0 in riserless mode');
assert.strictEqual(riserlessRes.riserDisplacementStrokes, 0, 'Riser displacement strokes must be 0 in riserless mode');
assert.strictEqual(riserlessRes.chokeLineStrokes, 0, 'Choke line strokes must be 0 in riserless mode');

// Annular volume must equal openHoleVolume + casingAnnularVolume
assert.strictEqual(riserlessRes.annularVolume, riserlessRes.openHoleVolume + riserlessRes.casingAnnularVolume, 'Annular volume must be sum of OH and casing only');
assert.strictEqual(riserlessRes.totalSystemVolume, riserlessRes.stringVolume + riserlessRes.annularVolume, 'Total system volume must exclude riser and choke');

// Total cycle strokes must be totalSystemVolume / pumpOutput
const expectedTotalStrokes = riserlessRes.totalSystemVolume / riserlessEngineInputs.pumpOutput;
assert.strictEqual(riserlessRes.totalCycleStrokes, expectedTotalStrokes, 'Total cycle strokes matches total system volume / pump output');

console.log('PASSED: Engine riserless calculation verified: riserLength=0, chokeLength=0, riser/choke volumes=0, strokes excluded!');

// 9.4 Risered Section Unchanged Verification
const riseredEngineInputs = {
  ...riserlessEngineInputs,
  hasRiser: true,
  sectionType: 'risered',
  riserLength: 500,
  chokeLength: 500,
  bopStatus: 'open'
};
const riseredRes = WellControlEngine.calculateVolumesAndStrokes(riseredEngineInputs, riserlessEngineRef);
assert.strictEqual(riseredRes.hasRiser, true, 'hasRiser must be true');
assert.strictEqual(riseredRes.sectionType, 'risered', 'sectionType must be risered');
assert.ok(riseredRes.riserVolume > 0, 'Riser volume must be > 0 for risered subsea stack');
assert.ok(riseredRes.strokesToBop > 0, 'Strokes to BOP must be > 0 for risered subsea stack');

console.log('PASSED: Risered subsea section calculations remain completely unchanged!\n');

// --- TEST 10: Subsea 36" Riserless Marine Elevations & Segment Volumes Verification ---
console.log('--- TEST 10: Subsea 36" Riserless Marine Elevations & Segment Volumes Verification ---');
const marineTestInputs = {
  holeSize: 36,
  airGap: 25,
  waterDepth: 300,
  seabedDepth: 325,
  returnsMode: 'riserless',
  hasRiser: false,
  sectionType: 'riserless',
  casingID: 28.0,
  holeMD: 800,
  shoeMD: 500,
  dcLength: 100,
  dcOD: 6.5,
  dcID: 2.8125,
  hwdpLength: 50,
  hwdpOD: 5.0,
  hwdpID: 3.0,
  dpLength: 650,
  dpOD: 5.0,
  dpID: 4.276,
  pumpOutput: 0.1176,
  spm: 60
};

const marineRes = WellControlEngine.calculateMarineSegmentVolumes(marineTestInputs);

console.log(`String Volume: ${marineRes.volumes.stringVolume.toFixed(2)} bbl (Expected: ~41.83 bbl)`);
console.log(`Surface to Bit Strokes: ${marineRes.strokes.surfaceToBitStrokes} stks (Expected: 356 stks)`);
assert.ok(Math.abs(marineRes.volumes.stringVolume - 41.83) <= 0.1, `String volume mismatch: ${marineRes.volumes.stringVolume}`);
assert.strictEqual(marineRes.strokes.surfaceToBitStrokes, 356, `Surface-to-bit strokes mismatch: ${marineRes.strokes.surfaceToBitStrokes}`);

console.log(`Open Hole Annular Volume: ${marineRes.volumes.openHoleAnnularVolume.toFixed(2)} bbl (Expected: 1209.76 bbl)`);
console.log(`Open Hole Geometric Volume: ${marineRes.volumes.openHoleGeometricVolume.toFixed(2)} bbl (Expected: 1239.16 bbl)`);
console.log(`Bit to Shoe Strokes: ${marineRes.strokes.bitToShoeStrokes} stks (Expected: 10288 stks)`);
assert.ok(Math.abs(marineRes.volumes.openHoleAnnularVolume - 1209.76) <= 0.1, `OH Annular mismatch: ${marineRes.volumes.openHoleAnnularVolume}`);
assert.ok(Math.abs(marineRes.volumes.openHoleGeometricVolume - 1239.16) <= 0.1, `OH Geo mismatch: ${marineRes.volumes.openHoleGeometricVolume}`);
assert.strictEqual(marineRes.strokes.bitToShoeStrokes, 10288, `Bit-to-shoe strokes mismatch: ${marineRes.strokes.bitToShoeStrokes}`);

console.log(`Cased Annular Volume: ${marineRes.volumes.casedAnnularVolume.toFixed(2)} bbl (Expected: 423.33 bbl)`);
console.log(`Cased Geometric Volume: ${marineRes.volumes.casedGeometricVolume.toFixed(2)} bbl (Expected: 437.28 bbl)`);
console.log(`Shoe to Seabed Strokes: ${marineRes.strokes.shoeToSeabedStrokes} stks (Expected: 3600 stks)`);
assert.ok(Math.abs(marineRes.volumes.casedAnnularVolume - 423.33) <= 0.1, `Cased Annular mismatch: ${marineRes.volumes.casedAnnularVolume}`);
assert.ok(Math.abs(marineRes.volumes.casedGeometricVolume - 437.28) <= 0.1, `Cased Geo mismatch: ${marineRes.volumes.casedGeometricVolume}`);
assert.strictEqual(marineRes.strokes.shoeToSeabedStrokes, 3600, `Shoe-to-seabed strokes mismatch: ${marineRes.strokes.shoeToSeabedStrokes}`);

console.log(`Bit to Seabed Annulus: ${marineRes.volumes.bitToSeabedAnnularVolume.toFixed(2)} bbl (Expected: 1633.09 bbl)`);
console.log(`Bit to Seabed Strokes: ${marineRes.strokes.bitToSeabedStrokes} stks (Expected: 13887 stks)`);
assert.ok(Math.abs(marineRes.volumes.bitToSeabedAnnularVolume - 1633.09) <= 0.1, `Bit to Seabed mismatch: ${marineRes.volumes.bitToSeabedAnnularVolume}`);
assert.strictEqual(marineRes.strokes.bitToSeabedStrokes, 13887, `Bit-to-seabed strokes mismatch: ${marineRes.strokes.bitToSeabedStrokes}`);

console.log(`Total System Volume: ${marineRes.volumes.totalSystemVolume.toFixed(2)} bbl (Expected: 1674.92 bbl)`);
console.log(`Total Cycle Strokes: ${marineRes.strokes.totalCycleStrokes} stks (Expected: 14243 stks)`);
assert.ok(Math.abs(marineRes.volumes.totalSystemVolume - 1674.92) <= 0.1, `Total system mismatch: ${marineRes.volumes.totalSystemVolume}`);
assert.strictEqual(marineRes.strokes.totalCycleStrokes, 14243, `Total cycle strokes mismatch: ${marineRes.strokes.totalCycleStrokes}`);

// Bottoms-up in riserless mode equals Bit-to-Seabed
assert.strictEqual(marineRes.strokes.bottomsUpStrokes, marineRes.strokes.bitToSeabedStrokes, 'Bottoms-up must equal bit-to-seabed in riserless mode');
assert.strictEqual(marineRes.volumes.riserAnnularVolume, 0, 'Riser annular volume must be 0 in riserless mode');

// Verify that custom edited ref values in ref.openHoleAnnular and ref.casingAnnular are respected
const customRef = {
  pumpOutput: 18.69,
  capacities: { DC: 4.02, HWDP: 9.15, DP: 9.15 },
  openHoleAnnular: { DC: 650.0, HWDP: 660.0, DP: 660.0 }, // in L/m
  casingAnnular: { DC: 380.0, HWDP: 390.0, DP: 390.0 } // in L/m
};
const customMarineRes = WellControlEngine.calculateMarineSegmentVolumes(
  marineTestInputs,
  customRef,
  { useRefCapacities: true, capacitiesInLiters: true }
);
assert.ok(customMarineRes.volumes.openHoleAnnularVolume > 0, 'Custom ref OH volume must be valid');
assert.ok(customMarineRes.volumes.casedAnnularVolume > 0, 'Custom ref Cased volume must be valid');
// OH volume with custom 650 & 660 L/m:
// 100m DC @ 650 L/m + 50m HWDP @ 660 L/m + 150m DP @ 660 L/m = 65000 + 33000 + 99000 = 197000 L / 158.987295 = 1239.09 bbl
assert.ok(Math.abs(customMarineRes.volumes.openHoleAnnularVolume - (197000 / 158.987295)) < 0.2, 'OH volume with custom ref values verified');

console.log('PASSED: Subsea 36" riserless marine segment calculations match exact hand-calculated oilfield formulas!\n');

// TEST 11: 3-Way Marine Elevations Solver & Case D Calculation
console.log('--- TEST 11: 3-Way Marine Elevations Solver & Case D Calculation ---');
assert.strictEqual(typeof WellControlEngine.solveMarineElevations, 'function', 'solveMarineElevations exported');

// Case A: Air Gap + Water Depth -> Seabed (auto)
const caseA = WellControlEngine.solveMarineElevations({
    airGap: '25',
    waterDepth: '300',
    seabed: '',
    editOrder: ['airGap'],
    changedField: 'waterDepth',
    prevAutoField: null,
});
assert.deepStrictEqual(caseA.values, { airGap: '25', waterDepth: '300', seabed: '325' }, 'Case A computes seabed=325');
assert.deepStrictEqual(caseA.editOrder, ['airGap', 'waterDepth'], 'Case A editOrder tracks 2 most recent');
assert.strictEqual(caseA.autoField, 'seabed', 'Case A marks seabed auto');
assert.strictEqual(caseA.error, null, 'Case A has no error');

// Sequence: from Case A (25, 300 -> 325), user edits Seabed = 400 -> Air Gap becomes auto = 100
const seqEdit = WellControlEngine.solveMarineElevations({
    airGap: '25',
    waterDepth: '300',
    seabed: '400',
    editOrder: caseA.editOrder,
    changedField: 'seabed',
    prevAutoField: caseA.autoField,
});
assert.deepStrictEqual(seqEdit.values, { airGap: '100', waterDepth: '300', seabed: '400' }, 'Sequence edit recalculates airGap=100');
assert.deepStrictEqual(seqEdit.editOrder, ['waterDepth', 'seabed'], 'Sequence drops oldest edited field (airGap)');
assert.strictEqual(seqEdit.autoField, 'airGap', 'Sequence marks airGap auto');
assert.strictEqual(seqEdit.error, null, 'Sequence has no error');

// Case B: Water Depth + Seabed -> Air Gap (auto)
const caseB = WellControlEngine.solveMarineElevations({
    airGap: '',
    waterDepth: '300',
    seabed: '325',
    editOrder: ['waterDepth'],
    changedField: 'seabed',
    prevAutoField: null,
});
assert.deepStrictEqual(caseB.values, { airGap: '25', waterDepth: '300', seabed: '325' }, 'Case B computes airGap=25');
assert.deepStrictEqual(caseB.editOrder, ['waterDepth', 'seabed']);
assert.strictEqual(caseB.autoField, 'airGap');
assert.strictEqual(caseB.error, null);

// Case C: Air Gap + Seabed -> Water Depth (auto)
const caseC = WellControlEngine.solveMarineElevations({
    airGap: '25',
    waterDepth: '',
    seabed: '325',
    editOrder: ['airGap'],
    changedField: 'seabed',
    prevAutoField: null,
});
assert.deepStrictEqual(caseC.values, { airGap: '25', waterDepth: '300', seabed: '325' }, 'Case C computes waterDepth=300');
assert.deepStrictEqual(caseC.editOrder, ['airGap', 'seabed']);
assert.strictEqual(caseC.autoField, 'waterDepth');
assert.strictEqual(caseC.error, null);

// Case D: Only Seabed entered -> Air Gap & Water Depth stay blank, no autoField, no error
const caseD = WellControlEngine.solveMarineElevations({
    airGap: '',
    waterDepth: '',
    seabed: '325',
    editOrder: [],
    changedField: 'seabed',
    prevAutoField: null,
});
assert.deepStrictEqual(caseD.values, { airGap: '', waterDepth: '', seabed: '325' }, 'Case D keeps airGap & waterDepth empty');
assert.deepStrictEqual(caseD.editOrder, ['seabed']);
assert.strictEqual(caseD.autoField, null);
assert.strictEqual(caseD.error, null);

// Negative cases: seabed < waterDepth or seabed < airGap
const negWater = WellControlEngine.solveMarineElevations({
    airGap: '',
    waterDepth: '300',
    seabed: '200',
    editOrder: ['waterDepth'],
    changedField: 'seabed',
    prevAutoField: null,
});
assert.strictEqual(negWater.values.airGap, '', 'Negative diff leaves calculated airGap blank');
assert.strictEqual(negWater.autoField, 'airGap');
assert.ok(negWater.error && negWater.error.message, 'Negative waterDepth vs seabed returns inline error');

const negAir = WellControlEngine.solveMarineElevations({
    airGap: '25',
    waterDepth: '',
    seabed: '10',
    editOrder: ['airGap'],
    changedField: 'seabed',
    prevAutoField: null,
});
assert.strictEqual(negAir.values.waterDepth, '', 'Negative airGap vs seabed leaves waterDepth blank');
assert.strictEqual(negAir.autoField, 'waterDepth');
assert.ok(negAir.error && negAir.error.message, 'Negative airGap vs seabed returns inline error');

// Floating-point rounding stability (0.1 + 0.2 -> '0.3')
const floatTest = WellControlEngine.solveMarineElevations({
    airGap: '0.1',
    waterDepth: '0.2',
    seabed: '',
    editOrder: ['airGap'],
    changedField: 'waterDepth',
    prevAutoField: null,
});
assert.strictEqual(floatTest.values.seabed, '0.3', 'Avoids IEEE-754 float noise (0.1 + 0.2 === 0.3)');

const floatSub = WellControlEngine.solveMarineElevations({
    airGap: '24.65',
    waterDepth: '',
    seabed: '324.9',
    editOrder: ['airGap'],
    changedField: 'seabed',
    prevAutoField: null,
});
assert.strictEqual(floatSub.values.waterDepth, '300.25', 'Subtracts decimals cleanly to 2dp');

// Invalid / partial numeric tokens & badInput
assert.strictEqual(
    WellControlEngine.solveMarineElevations({
        airGap: '25',
        waterDepth: '',
        seabed: '325',
        editOrder: ['airGap', 'seabed'],
        changedField: 'waterDepth',
        badInput: true,
    }).ignoredInvalid,
    true,
    'badInput=true ignores transient edit'
);
for (const tok of ['-', '.', '1e']) {
    assert.strictEqual(
        WellControlEngine.solveMarineElevations({
            airGap: tok,
            waterDepth: '300',
            seabed: '',
            editOrder: ['waterDepth'],
            changedField: 'airGap',
        }).ignoredInvalid,
        true,
        `Partial token "${tok}" is ignored safely`
    );
}

// Clearing fields one-by-one clears stale auto value when < 2 edited fields remain
const afterClearWd = WellControlEngine.solveMarineElevations({
    airGap: '25',
    waterDepth: '',
    seabed: '325',
    editOrder: ['airGap', 'waterDepth'],
    changedField: 'waterDepth',
    prevAutoField: 'seabed',
});
assert.deepStrictEqual(afterClearWd.values, { airGap: '25', waterDepth: '', seabed: '' }, 'Clearing edited field wipes stale auto seabed');
assert.deepStrictEqual(afterClearWd.editOrder, ['airGap']);
assert.strictEqual(afterClearWd.autoField, null);

const afterClearAg = WellControlEngine.solveMarineElevations({
    airGap: '',
    waterDepth: '',
    seabed: '',
    editOrder: afterClearWd.editOrder,
    changedField: 'airGap',
    prevAutoField: afterClearWd.autoField,
});
assert.deepStrictEqual(afterClearAg.values, { airGap: '', waterDepth: '', seabed: '' });
assert.deepStrictEqual(afterClearAg.editOrder, []);
assert.strictEqual(afterClearAg.autoField, null);

// Case D full calculation output (airGap=0, waterDepth=0, seabedDepth=325) must match Case A (25, 300, 325)
const calcCaseA = WellControlEngine.calculateMarineSegmentVolumes({
    ...marineTestInputs,
    airGap: 25,
    waterDepth: 300,
    seabedDepth: 325,
});
const calcCaseD = WellControlEngine.calculateMarineSegmentVolumes({
    ...marineTestInputs,
    airGap: 0,
    waterDepth: 0,
    seabedDepth: 325,
});
assert.strictEqual(calcCaseD.volumes.casedAnnularVolume, calcCaseA.volumes.casedAnnularVolume, 'Case D Cased Annular volume matches Case A');
assert.strictEqual(calcCaseD.volumes.openHoleAnnularVolume, calcCaseA.volumes.openHoleAnnularVolume, 'Case D Open Hole Annular volume matches Case A');
assert.strictEqual(calcCaseD.volumes.bitToSeabedAnnularVolume, calcCaseA.volumes.bitToSeabedAnnularVolume, 'Case D Bit-to-Seabed matches Case A');
assert.strictEqual(calcCaseD.volumes.totalSystemVolume, calcCaseA.volumes.totalSystemVolume, 'Case D Total System volume matches Case A');
assert.strictEqual(calcCaseD.strokes.shoeToSeabedStrokes, calcCaseA.strokes.shoeToSeabedStrokes, 'Case D Shoe-to-Seabed strokes match Case A');
assert.strictEqual(calcCaseD.strokes.bottomsUpStrokes, calcCaseA.strokes.bottomsUpStrokes, 'Case D Bottoms-Up strokes match Case A');
assert.strictEqual(calcCaseD.strokes.totalCycleStrokes, calcCaseA.strokes.totalCycleStrokes, 'Case D Total Cycle strokes match Case A');

console.log('PASSED: 3-way Marine Elevations solver & Case D calculations verified!\n');

// TEST 12: Shared Wellbore Depth Validation, Input Guard & Clamping
console.log('--- TEST 12: Shared Wellbore Depth Validation, Input Guard & Clamping ---');
assert.strictEqual(typeof WellControlEngine.guardDepthInputChange, 'function');
assert.strictEqual(typeof WellControlEngine.reconcileDepthsOnHoleChange, 'function');
assert.strictEqual(typeof WellControlEngine.validateWellboreDepths, 'function');

// Digit-by-digit typing up to Hole TVD (6000) and equality allowed
for (const seq of ['5', '55', '550', '5500', '6000']) {
  const g = WellControlEngine.guardDepthInputChange({
    field: 'shoeTVD',
    candidateRaw: seq,
    prevValidRaw: seq.slice(0, -1),
    wellType: 'vertical',
    holeTVD: '6000',
    holeMD: '6000',
    unitLabel: 'm'
  });
  assert.strictEqual(g.accepted, true, `Should accept Shoe TVD "${seq}" <= 6000`);
}

// Reject > Hole TVD (6001, 650000 paste)
const rej6001 = WellControlEngine.guardDepthInputChange({
  field: 'shoeTVD',
  candidateRaw: '6001',
  prevValidRaw: '600',
  wellType: 'vertical',
  holeTVD: '6000',
  holeMD: '6000',
  unitLabel: 'm'
});
assert.strictEqual(rej6001.accepted, false);
assert.strictEqual(rej6001.value, '600', 'Reverts to last valid value on keystroke rejection');
assert.ok(rej6001.message.includes('6000'), 'Includes max limit in message');

const rejPaste = WellControlEngine.guardDepthInputChange({
  field: 'shoeTVD',
  candidateRaw: '650000',
  prevValidRaw: '',
  wellType: 'vertical',
  holeTVD: '6000',
  holeMD: '6000',
  unitLabel: 'm'
});
assert.strictEqual(rejPaste.accepted, false);
assert.strictEqual(rejPaste.value, '');

// Reject when Hole TVD / Hole MD is empty or 0
const rejNoHole = WellControlEngine.guardDepthInputChange({
  field: 'shoeTVD',
  candidateRaw: '5',
  prevValidRaw: '',
  wellType: 'vertical',
  holeTVD: '',
  holeMD: '',
  unitLabel: 'm'
});
assert.strictEqual(rejNoHole.accepted, false);
assert.strictEqual(rejNoHole.message, 'Enter Hole TVD first');

const rejNoHoleMd = WellControlEngine.guardDepthInputChange({
  field: 'shoeMD',
  candidateRaw: '5',
  prevValidRaw: '',
  wellType: 'horizontal',
  holeTVD: '6000',
  holeMD: '0',
  unitLabel: 'm'
});
assert.strictEqual(rejNoHoleMd.accepted, false);
assert.strictEqual(rejNoHoleMd.message, 'Enter Hole MD first');

// Reject non-numeric, negatives, multiple decimals
for (const bad of ['-500', '55a', '55.5.5', '12..3', '1e4']) {
  const rBad = WellControlEngine.guardDepthInputChange({
    field: 'shoeTVD',
    candidateRaw: bad,
    prevValidRaw: '550',
    wellType: 'vertical',
    holeTVD: '6000',
    holeMD: '6000',
    unitLabel: 'm'
  });
  assert.strictEqual(rBad.accepted, false, `Should reject invalid token "${bad}"`);
  assert.strictEqual(rBad.value, '550');
}

// Clamping when Hole TVD lowered below Shoe TVD
const clampedVert = WellControlEngine.reconcileDepthsOnHoleChange({
  changedField: 'holeTVD',
  wellType: 'vertical',
  holeTVD: '5000',
  holeMD: '6000',
  shoeTVD: '5500',
  shoeMD: '5500'
});
assert.strictEqual(clampedVert.shoeTVD, '5000');
assert.strictEqual(clampedVert.shoeMD, '5000');
assert.strictEqual(clampedVert.notices.shoeTVD, 'Shoe TVD adjusted to match Hole TVD');

const clampedHorizMd = WellControlEngine.reconcileDepthsOnHoleChange({
  changedField: 'holeMD',
  wellType: 'horizontal',
  holeTVD: '5000',
  holeMD: '6000',
  shoeTVD: '4500',
  shoeMD: '6500'
});
assert.strictEqual(clampedHorizMd.shoeMD, '6000');
assert.strictEqual(clampedHorizMd.notices.shoeMD, 'Shoe MD adjusted to match Hole MD');

// Shared validateWellboreDepths Rules 1-5
assert.strictEqual(WellControlEngine.validateWellboreDepths({
  holeTVD: 6000, holeMD: 7500, shoeTVD: 5000, shoeMD: 6200,
  wellType: 'horizontal', requirePositive: true
}).valid, true, 'Valid horizontal depths pass');

const vRule1 = WellControlEngine.validateWellboreDepths({
  holeTVD: 6000, holeMD: 6000, shoeTVD: 650000, shoeMD: 650000,
  wellType: 'vertical', requirePositive: true
});
assert.strictEqual(vRule1.valid, false);
assert.ok(vRule1.byField.shoeTVD && vRule1.byField.shoeMD, 'Flags invalid restored depths');

const vRule3 = WellControlEngine.validateWellboreDepths({
  holeTVD: 6000, holeMD: 5500, shoeTVD: 5000, shoeMD: 4800,
  wellType: 'horizontal', requirePositive: true
});
assert.strictEqual(vRule3.valid, false);
assert.ok(vRule3.byField.holeMD && vRule3.byField.shoeMD, 'Flags MD < TVD in Horizontal Well');

const vRule5 = WellControlEngine.validateWellboreDepths({
  holeTVD: 6000, holeMD: 6000, shoeTVD: 300, shoeMD: 300,
  wellType: 'vertical', isRiserless: true, seabedDepth: 325, requirePositive: true
});
assert.strictEqual(vRule5.valid, false);
assert.ok(vRule5.byField.shoeMD.includes('seabed'), 'Enforces Riserless Seabed < Shoe MD');

console.log('PASSED: Shared wellbore depth validation, input guard, and clamping verified!\n');

// TEST 13: Shared Auto DP 1 Calculation & String Component Guards
console.log('--- TEST 13: Shared Auto DP 1 Calculation & String Component Guards ---');
assert.strictEqual(typeof WellControlEngine.computeAutoDpLength, 'function');
assert.strictEqual(typeof WellControlEngine.guardStringComponentInput, 'function');
assert.strictEqual(typeof WellControlEngine.validateStringComponents, 'function');

// Standard 17.5" case: Hole MD 6000, DC 400, HWDP 400 -> 5200.0
const dpCase1 = WellControlEngine.computeAutoDpLength({
  holeMD: '6000',
  components: { dcLength: '400', hwdpLength: '400' },
  unitLabel: 'm'
});
assert.strictEqual(dpCase1.valid, true);
assert.strictEqual(dpCase1.dpLength, 5200);
assert.strictEqual(dpCase1.display, '5200.0');

// Change DC to 500 -> 5100.0; clear HWDP -> 5500.0; multi-tier components summed
const dpCase2 = WellControlEngine.computeAutoDpLength({
  holeMD: '6000',
  components: { dcLength: '500', hwdpLength: '' },
  unitLabel: 'm'
});
assert.strictEqual(dpCase2.display, '5500.0', 'Empty HWDP treated as 0');

const dpMulti = WellControlEngine.computeAutoDpLength({
  holeMD: '6000',
  components: { dcLength: '200', dcLength2: '150', dcLength3: '50', hwdpLength: '400', dpLength2: '1000', dpLength3: '200' },
  unitLabel: 'm'
});
assert.strictEqual(dpMulti.dpLength, 4000);
assert.strictEqual(dpMulti.display, '4000.0', 'Sums all DC, HWDP & extra DP tiers');

// Floating point precision (no 5199.999999999 noise)
const dpFloat = WellControlEngine.computeAutoDpLength({
  holeMD: '6000.3',
  components: { dcLength: '400.1', hwdpLength: '400.2' },
  unitLabel: 'm'
});
assert.strictEqual(dpFloat.dpLength, 5200);
assert.strictEqual(dpFloat.display, '5200.0');

// Exact fill (DP 1 = 0.0 allowed)
const dpZero = WellControlEngine.computeAutoDpLength({
  holeMD: '1000',
  components: { dcLength: '600', hwdpLength: '400' },
  unitLabel: 'm'
});
assert.strictEqual(dpZero.valid, true);
assert.strictEqual(dpZero.dpLength, 0);
assert.strictEqual(dpZero.display, '0.0', 'DP 1 = 0.0 valid when components fill Hole MD');

// Missing / 0 Hole MD shows '-'
const dpMissing = WellControlEngine.computeAutoDpLength({
  holeMD: '',
  components: { dcLength: '400', hwdpLength: '400' },
  unitLabel: 'm'
});
assert.strictEqual(dpMissing.display, '-');
assert.strictEqual(dpMissing.dpLength, '');

// Lowered Hole MD below existing components -> invalid, '-', excess message
const dpExceeds = WellControlEngine.computeAutoDpLength({
  holeMD: '800',
  components: { dcLength: '500', hwdpLength: '400' },
  unitLabel: 'm'
});
assert.strictEqual(dpExceeds.valid, false);
assert.strictEqual(dpExceeds.exceedsHoleMD, true);
assert.strictEqual(dpExceeds.excess, 100);
assert.strictEqual(dpExceeds.display, '-', 'Exceeding components render "-" instead of negative');
assert.strictEqual(dpExceeds.message, 'String components exceed Hole MD by 100 m');

// Component input guard: DC 5800 with Hole MD 6000 & HWDP 400 rejected with Max: 5600 m
const gExceed = WellControlEngine.guardStringComponentInput({
  field: 'dcLength',
  candidateRaw: '5800',
  prevValidRaw: '400',
  holeMD: '6000',
  components: { dcLength: '5800', hwdpLength: '400' },
  unitLabel: 'm'
});
assert.strictEqual(gExceed.accepted, false);
assert.strictEqual(gExceed.value, '400');
assert.strictEqual(gExceed.maxAllowed, 5600);
assert.ok(gExceed.message.includes('Max: 5600 m'), 'Shows exact max allowed: ' + gExceed.message);

// Reject negative/non-numeric/double decimal on string component
for (const badComp of ['-100', '200a', '12.3.4']) {
  const gBad = WellControlEngine.guardStringComponentInput({
    field: 'dcLength',
    candidateRaw: badComp,
    prevValidRaw: '400',
    holeMD: '6000',
    components: { dcLength: badComp, hwdpLength: '400' },
    unitLabel: 'm'
  });
  assert.strictEqual(gBad.accepted, false);
  assert.strictEqual(gBad.value, '400');
}

// Allowing decreasing a component when existing state already exceeded lowered Hole MD
const gShrink = WellControlEngine.guardStringComponentInput({
  field: 'dcLength',
  candidateRaw: '200',
  prevValidRaw: '500',
  holeMD: '800',
  components: { dcLength: '200', hwdpLength: '900' },
  unitLabel: 'm'
});
assert.strictEqual(gShrink.accepted, true, 'Allows shrinking excessive component field cleanly');

console.log('PASSED: Shared auto DP 1 calculation & string component guards verified!\n');

// TEST 14: Subsea With-Riser Water Depth / Air Gap Derivation, Validation & Migration
console.log('--- TEST 14: Subsea With-Riser Single Source of Truth ---');
assert.strictEqual(typeof WellControlEngine.computeDerivedRiserLength, 'function');
assert.strictEqual(typeof WellControlEngine.guardWithRiserElevationInput, 'function');
assert.strictEqual(typeof WellControlEngine.migrateSubseaRiserInputs, 'function');

// 14.1 Auto mode: 1000 + 25 = 1025, 1100 + 25 = 1125
const wrAuto1 = WellControlEngine.computeDerivedRiserLength({
  waterDepth: '1000',
  airGap: '25',
  manualMode: false,
  unitLabel: 'm'
});
assert.strictEqual(wrAuto1.effectiveDisplay, '1025');
assert.strictEqual(wrAuto1.differsFromAuto, false);

const wrAuto2 = WellControlEngine.computeDerivedRiserLength({
  waterDepth: '1100',
  airGap: '25',
  manualMode: false,
  unitLabel: 'm'
});
assert.strictEqual(wrAuto2.effectiveDisplay, '1125');

// 14.2 Manual override warning (> 10 m difference) vs small tolerance (<= 10 m)
const wrManWarn = WellControlEngine.computeDerivedRiserLength({
  waterDepth: '1100',
  airGap: '25',
  manualRiserLength: '500',
  manualMode: true,
  unitLabel: 'm'
});
assert.strictEqual(wrManWarn.differsFromAuto, true);
assert.strictEqual(wrManWarn.warningMessage, 'Riser length differs from water depth + air gap');

const wrManOk = WellControlEngine.computeDerivedRiserLength({
  waterDepth: '1000',
  airGap: '25',
  manualRiserLength: '1035',
  manualMode: true,
  unitLabel: 'm'
});
assert.strictEqual(wrManOk.differsFromAuto, false, '10 m exact diff should not warn');

// 14.3 With-Riser validation: waterDepth > 0, airGap >= 0, shoeMD > riserLength, holeMD > shoeMD
const wrValOk = WellControlEngine.validateWellboreDepths({
  holeTVD: '5000', holeMD: '5000', shoeTVD: '4599', shoeMD: '4599',
  wellType: 'vertical', isWithRiser: true, waterDepth: '1000', airGap: '25', riserLength: '1025', requirePositive: true
});
assert.strictEqual(wrValOk.valid, true, 'Acceptance depths 5000/4599/1025 pass');

const wrZeroWd = WellControlEngine.validateWellboreDepths({
  holeTVD: '5000', holeMD: '5000', shoeTVD: '4599', shoeMD: '4599',
  wellType: 'vertical', isWithRiser: true, waterDepth: '0', airGap: '25', riserLength: '25', requirePositive: true
});
assert.strictEqual(wrZeroWd.valid, false);
assert.ok(wrZeroWd.byField.waterDepth, 'Rejects Water Depth = 0');

const wrZeroAgOk = WellControlEngine.validateWellboreDepths({
  holeTVD: '5000', holeMD: '5000', shoeTVD: '4599', shoeMD: '4599',
  wellType: 'vertical', isWithRiser: true, waterDepth: '1000', airGap: '0', riserLength: '1000', requirePositive: true
});
assert.strictEqual(wrZeroAgOk.valid, true, 'Accepts Air Gap = 0');

const wrShoeAboveBop = WellControlEngine.validateWellboreDepths({
  holeTVD: '5000', holeMD: '5000', shoeTVD: '1025', shoeMD: '1025',
  wellType: 'vertical', isWithRiser: true, waterDepth: '1000', airGap: '25', riserLength: '1025', requirePositive: true
});
assert.strictEqual(wrShoeAboveBop.valid, false);
assert.ok(wrShoeAboveBop.byField.shoeMD.includes('BOP depth'), 'Blocks Shoe MD <= riserLength');

const wrShoeEqHole = WellControlEngine.validateWellboreDepths({
  holeTVD: '5000', holeMD: '5000', shoeTVD: '5000', shoeMD: '5000',
  wellType: 'vertical', isWithRiser: true, waterDepth: '1000', airGap: '25', riserLength: '1025', requirePositive: true
});
assert.strictEqual(wrShoeEqHole.valid, false);
assert.ok(wrShoeEqHole.byField.shoeMD.includes('greater than Shoe MD'), 'Blocks Hole MD <= Shoe MD in With Riser');

// 14.4 Migration from legacy kill-sheet waterDepth_m / airGap_m + mismatched riserLength
const legacyMismatch = WellControlEngine.migrateSubseaRiserInputs({
  waterDepth_m: 1000,
  airGap_m: 25,
  riserLength: 500
}, { unitSystem: 'bbl/m', isSubseaWithRiser: true });
assert.strictEqual(legacyMismatch.waterDepth, 1000);
assert.strictEqual(legacyMismatch.airGap, 25);
assert.strictEqual(legacyMismatch.riserLength, 500);
assert.strictEqual(legacyMismatch.riserLengthManual, true, 'Mismatched legacy riserLength flags manual override');

const legacyMatch = WellControlEngine.migrateSubseaRiserInputs({
  waterDepth_m: 1000,
  airGap_m: 25,
  riserLength: ''
}, { unitSystem: 'bbl/m', isSubseaWithRiser: true });
assert.strictEqual(legacyMatch.waterDepth, 1000);
assert.strictEqual(legacyMatch.airGap, 25);
assert.strictEqual(legacyMatch.riserLength, 1025);
assert.strictEqual(legacyMatch.riserLengthManual, false);

// 14.5 Kill sheet uses explicit airGap=0 without reverting to default 25 and supports shared waterDepth/airGap
const ksZeroAg = WellControlEngine.calculateKillSheet({
  rigType: 'SUBSEA_FLOATER', flowType: 'subsea',
  holeTVD: 5000, shoeTVD: 4599, omw: 9.2, lotEmw: 12.0, krp: 23, clf: 140, sidp: 250, sicp: 222,
  waterDepth: 1000, airGap: 0, riserLength: 1000, seawaterDensity: 8.55,
  surfaceToBitStrokes: 2271, stringVolume: 267.06, annularVolume: 5265.82
});
assert.strictEqual(ksZeroAg.airGapM, 0, 'airGap=0 respected in Kill Sheet');
assert.strictEqual(ksZeroAg.waterDepthM, 1000, 'waterDepth=1000 read in Kill Sheet');

console.log('PASSED: Subsea With-Riser derivation, validation, migration & Kill Sheet parity verified!\n');

// -----------------------------------------------------------------
// TEST 15: SUBSEA RISER MARGIN & BARITE MIXING VOLUME / TONNES FIXES
// -----------------------------------------------------------------
console.log('--- TEST 15: Subsea Riser Margin (OMW & KMW) & Barite Mixing ---');

// 15.1 Riser Margin unit helper + 12.25" case (OMW 9.2, KMW 9.5, SW 8.55, WD 1000, AG 25, Hole TVD 6000)
const rmOmw = WellControlEngine.computeSubseaRiserMargin({
  mwPpg: 9.2, seawaterDensityPpg: 8.55, waterDepthM: 1000, airGapM: 25, holeTvdM: 6000
});
assert.strictEqual(rmOmw.lossPsi.toFixed(1), '150.1', 'Loss psi expected 150.1');
assert.strictEqual(rmOmw.deltaBhpPsi.toFixed(1), '-150.1', 'Delta BHP expected -150.1');
assert.strictEqual(rmOmw.riserMarginPpg.toFixed(3), '0.177', 'Riser margin OMW 3-dec expected 0.177');
assert.strictEqual(rmOmw.riserMarginPpg.toFixed(2), '0.18', 'Riser margin OMW 2-dec expected 0.18');

const rmKmw = WellControlEngine.computeSubseaRiserMargin({
  mwPpg: 9.5, seawaterDensityPpg: 8.55, waterDepthM: 1000, airGapM: 25, holeTvdM: 6000
});
assert.strictEqual(rmKmw.riserMarginPpg.toFixed(3), '0.239', 'Riser margin KMW 3-dec expected 0.239');
assert.strictEqual(rmKmw.riserMarginPpg.toFixed(2), '0.24', 'Riser margin KMW 2-dec expected 0.24');

// 15.2 Second case: WD 500, AG 25, TVD 5000, OMW 9.2, SW 8.55
const rm500 = WellControlEngine.computeSubseaRiserMargin({
  mwPpg: 9.2, seawaterDensityPpg: 8.55, waterDepthM: 500, airGapM: 25, holeTvdM: 5000
});
assert.strictEqual(rm500.lossPsi.toFixed(1), '94.7', 'WD 500 loss psi expected 94.7');
assert.strictEqual(rm500.riserMarginPpg.toFixed(2), '0.12', 'WD 500 riser margin expected 0.12');

// 15.3 Clamp when lossPsi <= 0
const rmClamp = WellControlEngine.computeSubseaRiserMargin({
  mwPpg: 8.0, seawaterDensityPpg: 8.55, waterDepthM: 1000, airGapM: 0, holeTvdM: 5000
});
assert.strictEqual(rmClamp.lossPsi, 0);
assert.strictEqual(rmClamp.riserMarginPpg, 0);

// 15.4 Full Kill Sheet 12.25" With-Riser (+20% reserve checked vs unchecked, canonical _bbl + addReserve property names)
const ks1225Checked = WellControlEngine.calculateKillSheet({
  rigType: 'SUBSEA_FLOATER', flowType: 'subsea',
  holeTVD: 6000, shoeTVD: 4599, omw: 9.2, lotEmw: 14.5, krp: 23, clf: 140, sidp: 250, sicp: 222,
  waterDepth: 1000, airGap: 25, riserLength: 1025, seawaterDensity: 8.55,
  surfaceToBitStrokes: 2271,
  totalSystemVolume_bbl: 3567.73,
  addReserve: true
});

assert.strictEqual(ks1225Checked.kmwUsed.toFixed(2), '9.50');
assert.strictEqual(ks1225Checked.subseaMargins.riserMarginPpg.toFixed(2), '0.18');
assert.strictEqual(ks1225Checked.subseaMargins.riserMarginWithKmwPpg.toFixed(2), '0.24');
assert.strictEqual(Math.round(ks1225Checked.subseaMargins.bhpReductionPsi), 150);
assert.strictEqual(ks1225Checked.volToMix_bbl.toFixed(1), '4281.3');
assert.strictEqual(ks1225Checked.bariteSacksPer100Bbl.toFixed(2), '16.77');
assert.strictEqual(ks1225Checked.bariteSacksPer100BblDisplay.toFixed(2), '16.77');
assert.strictEqual(ks1225Checked.totalBariteSacks, 718);
assert.strictEqual(ks1225Checked.totalBariteTonnes.toFixed(1), '32.6');

const ks1225Unchecked = WellControlEngine.calculateKillSheet({
  rigType: 'SUBSEA_FLOATER', flowType: 'subsea',
  holeTVD: 6000, shoeTVD: 4599, omw: 9.2, lotEmw: 14.5, krp: 23, clf: 140, sidp: 250, sicp: 222,
  waterDepth: 1000, airGap: 25, riserLength: 1025, seawaterDensity: 8.55,
  surfaceToBitStrokes: 2271,
  totalSystemVolume_bbl: 3567.73,
  addReserve: false
});
assert.strictEqual(ks1225Unchecked.volToMix_bbl.toFixed(1), '3567.7');
assert.strictEqual(ks1225Unchecked.totalBariteSacks, 599);

// 15.5 Full Kill Sheet 17.5" With-Riser (5532.88 bbl + 20% = 6639.5 bbl -> 1114 sk, 50.5 t)
const ks175 = WellControlEngine.calculateKillSheet({
  rigType: 'SUBSEA_FLOATER', flowType: 'subsea',
  holeTVD: 6000, shoeTVD: 4599, omw: 9.2, lotEmw: 14.5, krp: 23, clf: 140, sidp: 250, sicp: 222,
  waterDepth: 1000, airGap: 25, riserLength: 1025, seawaterDensity: 8.55,
  surfaceToBitStrokes: 2271,
  totalSystemVolume_bbl: 5532.88,
  addSurfaceReserve: true
});
assert.strictEqual(ks175.volToMix_bbl.toFixed(1), '6639.5');
assert.strictEqual(ks175.totalBariteSacks, 1114);
assert.strictEqual(ks175.totalBariteTonnes.toFixed(1), '50.5');

console.log('PASSED: Riser Margin (OMW & KMW) and Barite Mixing formulas verified!\n');

// -----------------------------------------------------------------
// TEST 16: SHARED IWCF KMW CEILING HELPER (PPG & SI/SG/KG_L)
// -----------------------------------------------------------------
console.log('--- TEST 16: IWCF KMW Ceiling Helper & SI/Metric Support ---');
assert.strictEqual(WellControlEngine.roundKmw(10.79), 10.8);
assert.strictEqual(WellControlEngine.roundKmw(11.23), 11.3);
assert.strictEqual(WellControlEngine.roundKmw(10.73), 10.8);
assert.strictEqual(WellControlEngine.roundKmw(11.03), 11.1);
assert.strictEqual(WellControlEngine.roundKmw(9.444), 9.5);
assert.strictEqual(WellControlEngine.roundKmw(9.50), 9.5);
assert.strictEqual(WellControlEngine.roundKmw(9.4 + 0.1), 9.5, 'IEEE-754 9.4+0.1 should stay 9.5');

// SI/metric (kg/l or SG): round up to 2 decimal places
assert.strictEqual(WellControlEngine.roundKmw(1.131, 'SG'), 1.14);
assert.strictEqual(WellControlEngine.roundKmw(1.11, 'kg/l'), 1.11);
assert.strictEqual(WellControlEngine.roundKmw(1.110001, 'SG'), 1.12);
assert.strictEqual(WellControlEngine.roundKmw(1.234, 'm3/m'), 1.24);

// Downstream SI/metric calculateKillSheet propagation check
const ksSi = WellControlEngine.calculateKillSheet({
  rigType: 'SUBSEA_FLOATER', flowType: 'subsea',
  holeTVD: 6000, shoeTVD: 4500, omw: 9.2, lotEmw: 12.0, krp: 23, clf: 140, sidp: 250, sicp: 222,
  waterDepth: 1000, airGap: 25, riserLength: 1025, seawaterDensity: 8.55,
  surfaceToBitStrokes: 2271,
  totalSystemVolume_bbl: 3567.73,
  addSurfaceReserve: true,
  unitSystem: 'm3/m',
  densityUnit: 'SG'
});
const ksSiSgUsed = ksSi.kmwUsed / 8.3454;
assert.strictEqual(ksSiSgUsed.toFixed(2), '1.14', 'SI KMW must round up to 2 decimals in SG (1.1316 -> 1.14)');
assert.ok(Math.abs(ksSi.fcp - (23 * ksSi.kmwUsed / 9.2)) < 1e-9, 'FCP must use SI rounded kmwUsed');
assert.ok(ksSi.baritePer100Bbl > 0 && Math.abs(ksSi.baritePer100Bbl - (1470 * (ksSi.kmwUsed - 9.2) / (35.8 - ksSi.kmwUsed))) < 1e-9, 'Barite must use SI rounded kmwUsed');

console.log('PASSED: IWCF roundKmw (1 dec ppg, 2 dec SG/kg/l) and downstream usage verified!\n');

// -----------------------------------------------------------------
// TEST 17: SUBSEA RISERLESS SPUD / CONDUCTOR (> 30") VALIDATION & MATH
// -----------------------------------------------------------------
console.log('--- TEST 17: Subsea Riserless Spud / Conductor (> 30") ---');

// 17.1 Validation: 42" and 36" and Custom 32" allow Shoe TVD = 0 & Shoe MD = 0 (or blank)
const spud42Zero = WellControlEngine.validateWellboreDepths({
  holeTVD: '800', holeMD: '800', shoeTVD: '0', shoeMD: '0',
  wellType: 'vertical', isRiserless: true, holeSize: 42, seabedDepth: '325', requirePositive: true
});
assert.strictEqual(spud42Zero.valid, true, '42" Riserless must allow Shoe TVD=0 & Shoe MD=0');

const spud36Blank = WellControlEngine.validateWellboreDepths({
  holeTVD: '800', holeMD: '800', shoeTVD: '', shoeMD: '',
  wellType: 'vertical', isRiserless: true, holeSize: 36, seabedDepth: '325', requirePositive: true
});
assert.strictEqual(spud36Blank.valid, true, '36" Riserless must allow blank Shoe TVD & Shoe MD');

const spudCustom32 = WellControlEngine.validateWellboreDepths({
  holeTVD: '800', holeMD: '800', shoeTVD: '0', shoeMD: '0',
  wellType: 'horizontal', isRiserless: true, holeSize: 32, seabedDepth: '325', requirePositive: true
});
assert.strictEqual(spudCustom32.valid, true, 'Custom > 30" Riserless must allow Shoe=0');

// 17.2 Seabed >= Hole MD still blocked when Shoe = 0
const spudBadSeabed = WellControlEngine.validateWellboreDepths({
  holeTVD: '300', holeMD: '300', shoeTVD: '0', shoeMD: '0',
  wellType: 'vertical', isRiserless: true, holeSize: 42, seabedDepth: '325', requirePositive: true
});
assert.strictEqual(spudBadSeabed.valid, false);
assert.strictEqual(spudBadSeabed.byField.seabedDepth, 'Seabed depth must be less than Hole MD');

// 17.3 Non-zero Shoe MD on 36"/42" enforces Shoe MD > Seabed Depth and Shoe MD <= Hole MD
const spudAboveSeabed = WellControlEngine.validateWellboreDepths({
  holeTVD: '800', holeMD: '800', shoeTVD: '200', shoeMD: '200',
  wellType: 'vertical', isRiserless: true, holeSize: 42, seabedDepth: '325', requirePositive: true
});
assert.strictEqual(spudAboveSeabed.valid, false);
assert.strictEqual(spudAboveSeabed.byField.shoeMD, 'Shoe is above the seabed');

const spudExceedsHole = WellControlEngine.validateWellboreDepths({
  holeTVD: '800', holeMD: '800', shoeTVD: '900', shoeMD: '900',
  wellType: 'vertical', isRiserless: true, holeSize: 36, seabedDepth: '325', requirePositive: true
});
assert.strictEqual(spudExceedsHole.valid, false);
assert.ok(spudExceedsHole.byField.shoeMD.includes('cannot be greater than Hole MD'));

// 17.4 <= 30" (e.g. 26", 17.5") keeps standard rules (Shoe = 0 disallowed)
const hole26Zero = WellControlEngine.validateWellboreDepths({
  holeTVD: '800', holeMD: '800', shoeTVD: '0', shoeMD: '0',
  wellType: 'vertical', isRiserless: true, holeSize: 26, seabedDepth: '325', requirePositive: true
});
assert.strictEqual(hole26Zero.valid, false, '26" (<= 30") must NOT allow Shoe = 0');

// 17.5 Segment Volume & Stroke Math when Hole Size = 36" & Shoe MD = 0 (open hole from Seabed 325m -> Hole MD 800m)
const spud36Math = WellControlEngine.calculateMarineSegmentVolumes({
  ...marineTestInputs,
  holeSize: 36,
  shoeMD: 0
});
assert.strictEqual(spud36Math.hasNoPriorCasing, true);
const expected36OhGeo = (800 - 325) * ((36 * 36) / 1029.4) * 3.28084;
assert.ok(Math.abs(spud36Math.volumes.openHoleGeometricVolume - expected36OhGeo) < 0.05, `Expected 36" spud OH Geo over [325..800], got ${spud36Math.volumes.openHoleGeometricVolume}`);
assert.strictEqual(spud36Math.volumes.casedAnnularVolume, 0, 'Cased annular volume must be 0');
assert.strictEqual(spud36Math.volumes.casedGeometricVolume, 0, 'Cased geometric volume must be 0');
assert.strictEqual(spud36Math.strokes.shoeToSeabedStrokes, 0, 'Shoe to seabed strokes must be 0');
assert.strictEqual(spud36Math.timesMin.shoeToSeabed, 0, 'Shoe to seabed time must be 0');
assert.strictEqual(spud36Math.intervals.shoeToSeabed, 'No prior casing set (Open hole from seabed)');
assert.strictEqual(spud36Math.volumes.openHoleAnnularVolume, spud36Math.volumes.bitToSeabedAnnularVolume, 'OH equals Bit->Seabed when no casing');
assert.strictEqual(spud36Math.strokes.bitToShoeStrokes, spud36Math.strokes.bitToSeabedStrokes);
assert.strictEqual(spud36Math.strokes.bottomsUpStrokes, spud36Math.strokes.bitToSeabedStrokes);
assert.ok(Math.abs(spud36Math.volumes.totalSystemVolume - (spud36Math.volumes.stringVolume + spud36Math.volumes.bitToSeabedAnnularVolume)) < 1e-9);

// 17.6 42" spud with Shoe MD = 0 uses 42" geometric & annular capacities over [Seabed..Hole MD]
const spud42Math = WellControlEngine.calculateMarineSegmentVolumes({
  ...marineTestInputs,
  holeSize: 42,
  shoeMD: 0
});
assert.strictEqual(spud42Math.hasNoPriorCasing, true);
const expected42OhGeo = (800 - 325) * ((42 * 42) / 1029.4) * 3.28084;
assert.ok(Math.abs(spud42Math.volumes.openHoleGeometricVolume - expected42OhGeo) < 0.05);
assert.strictEqual(spud42Math.volumes.casedAnnularVolume, 0);

console.log('PASSED: Subsea Riserless spud/conductor (> 30") validation and open-hole math verified!\n');

// -----------------------------------------------------------------
// TEST 18: SURFACE STACK TOP-HOLE ZERO-SHOE (LAND > 20" & JACKUP >= 30" SEABED RETURNS)
// -----------------------------------------------------------------
console.log('--- TEST 18: Surface Stack Top-Hole (Land > 20" & Jackup >= 30" Seabed Returns) ---');

assert.strictEqual(typeof WellControlEngine.isZeroShoeAllowedHole, 'function', 'isZeroShoeAllowedHole exported');
assert.strictEqual(typeof WellControlEngine.isJackupTopHole, 'function', 'isJackupTopHole exported');

// 18.1 Shared trigger helper truth table
assert.strictEqual(WellControlEngine.isZeroShoeAllowedHole({ flowType: 'surface', rigType: 'LAND', holeSize: 26 }), true, 'Land 26" allows zero shoe');
assert.strictEqual(WellControlEngine.isZeroShoeAllowedHole({ flowType: 'surface', rigType: 'LAND', holeSize: 36 }), true, 'Land 36" allows zero shoe');
assert.strictEqual(WellControlEngine.isZeroShoeAllowedHole({ flowType: 'surface', rigType: 'LAND', holeSize: 22 }), true, 'Land 22" custom allows zero shoe');
assert.strictEqual(WellControlEngine.isZeroShoeAllowedHole({ flowType: 'surface', rigType: 'LAND', holeSize: 20 }), false, 'Land 20" rejects zero shoe (must be > 20)');
assert.strictEqual(WellControlEngine.isZeroShoeAllowedHole({ flowType: 'surface', rigType: 'LAND', holeSize: 17.5 }), false, 'Land 17.5" rejects zero shoe');

assert.strictEqual(WellControlEngine.isZeroShoeAllowedHole({ flowType: 'surface', rigType: 'JACKUP', holeSize: 36 }), true, 'Jackup 36" allows zero shoe');
assert.strictEqual(WellControlEngine.isZeroShoeAllowedHole({ flowType: 'surface', rigType: 'JACKUP', holeSize: 42 }), true, 'Jackup 42" allows zero shoe');
assert.strictEqual(WellControlEngine.isZeroShoeAllowedHole({ flowType: 'surface', rigType: 'JACKUP', holeSize: 30 }), true, 'Jackup 30" counts as top-hole drilling (>= 30)');
assert.strictEqual(WellControlEngine.isZeroShoeAllowedHole({ flowType: 'surface', rigType: 'JACKUP', holeSize: 26 }), false, 'Jackup 26" rejects zero shoe');
assert.strictEqual(WellControlEngine.isJackupTopHole({ flowType: 'surface', rigType: 'JACKUP', holeSize: 30 }), true, 'Jackup 30" is Jackup top-hole');
assert.strictEqual(WellControlEngine.isJackupTopHole({ flowType: 'surface', rigType: 'JACKUP', holeSize: 26 }), false, 'Jackup 26" is not Jackup top-hole');

assert.strictEqual(WellControlEngine.isZeroShoeAllowedHole({ flowType: 'subsea', isRiserless: true, holeSize: 36 }), true, 'Riserless 36" allows zero shoe');
assert.strictEqual(WellControlEngine.isZeroShoeAllowedHole({ flowType: 'subsea', isRiserless: true, holeSize: 42 }), true, 'Riserless 42" allows zero shoe');
assert.strictEqual(WellControlEngine.isZeroShoeAllowedHole({ flowType: 'subsea', isRiserless: true, holeSize: 30 }), true, 'Riserless 30" counts as top-hole drilling (>= 30)');
assert.strictEqual(WellControlEngine.isZeroShoeAllowedHole({ flowType: 'subsea', isRiserless: true, holeSize: 26 }), false, 'Riserless 26" rejects zero shoe');
assert.strictEqual(WellControlEngine.isZeroShoeAllowedHole({ flowType: 'subsea', isRiserless: false, holeSize: 36 }), false, 'With-Riser 36" never allows zero shoe');

// 18.2 Depth validation on Surface Stack (Land & Jackup)
const surfLand26Zero = WellControlEngine.validateWellboreDepths({
  holeTVD: '800', holeMD: '800', shoeTVD: '0', shoeMD: '0',
  wellType: 'vertical', flowType: 'surface', rigType: 'LAND', holeSize: 26, requirePositive: true
});
assert.strictEqual(surfLand26Zero.valid, true, 'Land 26" allows Shoe TVD/MD = 0');

const surfLand26Blank = WellControlEngine.validateWellboreDepths({
  holeTVD: '800', holeMD: '800', shoeTVD: '', shoeMD: '',
  wellType: 'vertical', flowType: 'surface', rigType: 'LAND', holeSize: 26, requirePositive: true
});
assert.strictEqual(surfLand26Blank.valid, true, 'Land 26" allows blank Shoe TVD/MD');

const surfLandCustom22Zero = WellControlEngine.validateWellboreDepths({
  holeTVD: '800', holeMD: '950', shoeTVD: '0', shoeMD: '0',
  wellType: 'horizontal', flowType: 'surface', rigType: 'LAND', holeSize: 22, requirePositive: true
});
assert.strictEqual(surfLandCustom22Zero.valid, true, 'Land Custom 22" horizontal allows Shoe = 0');

const surfJackup36Zero = WellControlEngine.validateWellboreDepths({
  holeTVD: '800', holeMD: '800', shoeTVD: '0', shoeMD: '0',
  wellType: 'vertical', flowType: 'surface', rigType: 'JACKUP', holeSize: 36, waterDepth: '100', airGap: '25', requirePositive: true
});
assert.strictEqual(surfJackup36Zero.valid, true, 'Jackup 36" allows Shoe TVD/MD = 0');

const surfJackup30Zero = WellControlEngine.validateWellboreDepths({
  holeTVD: '800', holeMD: '800', shoeTVD: '0', shoeMD: '0',
  wellType: 'vertical', flowType: 'surface', rigType: 'JACKUP', holeSize: 30, waterDepth: '100', airGap: '25', requirePositive: true
});
assert.strictEqual(surfJackup30Zero.valid, true, 'Jackup 30" allows Shoe TVD/MD = 0');

const surfJackup32Blank = WellControlEngine.validateWellboreDepths({
  holeTVD: '800', holeMD: '800', shoeTVD: '', shoeMD: '',
  wellType: 'vertical', flowType: 'surface', rigType: 'JACKUP', holeSize: 32, requirePositive: true
});
assert.strictEqual(surfJackup32Blank.valid, true, 'Jackup Custom 32" allows blank Shoe');

// Jackup >= 30" seabed return validation checks
const jackupHoleAboveSeabed = WellControlEngine.validateWellboreDepths({
  holeTVD: '120', holeMD: '120', shoeTVD: '0', shoeMD: '0',
  wellType: 'vertical', flowType: 'surface', rigType: 'JACKUP', holeSize: 30, waterDepth: '100', airGap: '25', requirePositive: true
});
assert.strictEqual(jackupHoleAboveSeabed.valid, false, 'Jackup 30" blocks Hole MD <= mudline (125m)');
assert.ok(jackupHoleAboveSeabed.byField.holeMD, 'Flags holeMD when <= mudline');

const jackupShoeAboveSeabed = WellControlEngine.validateWellboreDepths({
  holeTVD: '800', holeMD: '800', shoeTVD: '100', shoeMD: '100',
  wellType: 'vertical', flowType: 'surface', rigType: 'JACKUP', holeSize: 36, waterDepth: '100', airGap: '25', requirePositive: true
});
assert.strictEqual(jackupShoeAboveSeabed.valid, false, 'Jackup 36" blocks non-zero Shoe <= mudline (125m)');
assert.ok(jackupShoeAboveSeabed.byField.shoeMD, 'Flags shoeMD when <= mudline');

// Smaller hole sizes MUST still reject Shoe = 0
for (const [rigType, holeSize] of [['LAND', 17.5], ['LAND', 20], ['JACKUP', 26], ['JACKUP', 17.5]]) {
  const resZero = WellControlEngine.validateWellboreDepths({
    holeTVD: '800', holeMD: '800', shoeTVD: '0', shoeMD: '0',
    wellType: 'vertical', flowType: 'surface', rigType, holeSize, requirePositive: true
  });
  assert.strictEqual(resZero.valid, false, `${rigType} ${holeSize}" must reject Shoe = 0`);
  assert.ok(resZero.byField.shoeTVD || resZero.byField.shoeMD, `${rigType} ${holeSize}" must attach shoe field error`);
}

// Non-zero shoe > hole MUST still be blocked even in zero-shoe holes
const surfLand26BadShoe = WellControlEngine.validateWellboreDepths({
  holeTVD: '500', holeMD: '500', shoeTVD: '600', shoeMD: '600',
  wellType: 'vertical', flowType: 'surface', rigType: 'LAND', holeSize: 26, requirePositive: true
});
assert.strictEqual(surfLand26BadShoe.valid, false, 'Land 26" still blocks non-zero Shoe > Hole');
assert.ok(surfLand26BadShoe.byField.shoeTVD, 'Land 26" flags shoeTVD when > holeTVD');

const surfJackup36BadShoe = WellControlEngine.validateWellboreDepths({
  holeTVD: '500', holeMD: '500', shoeTVD: '400', shoeMD: '600',
  wellType: 'horizontal', flowType: 'surface', rigType: 'JACKUP', holeSize: 36, requirePositive: true
});
assert.strictEqual(surfJackup36BadShoe.valid, false, 'Jackup 36" still blocks non-zero Shoe MD > Hole MD');
assert.ok(surfJackup36BadShoe.byField.shoeMD, 'Jackup 36" flags shoeMD when > holeMD');

const surfLand26ValidNonZero = WellControlEngine.validateWellboreDepths({
  holeTVD: '800', holeMD: '800', shoeTVD: '200', shoeMD: '200',
  wellType: 'vertical', flowType: 'surface', rigType: 'LAND', holeSize: 26, requirePositive: true
});
assert.strictEqual(surfLand26ValidNonZero.valid, true, 'Land 26" allows valid non-zero shoe');

// 18.3 Surface zero-shoe open-hole & stroke math (Land 26", Jackup 36" without & with marine elevations)
const surfZeroRef = {
  capacities: { DC: 0.02, HWDP: 0.03, DP: 0.06 },
  openHoleAnnular: { DC: 0.50, HWDP: 0.55, DP: 0.55 },
  casingAnnular: { DC: 0.99, HWDP: 0.99, DP: 0.99 },
  riserAnnular: 0,
  chokeCapacity: 0,
  pumpOutput: 0.1
};

const land26ZeroRes = WellControlEngine.calculateVolumesAndStrokes({
  flowType: 'surface', rigType: 'LAND', holeSize: 26,
  holeTVD: 800, holeMD: 800, shoeTVD: 0, shoeMD: 0,
  dcLength: 100, hwdpLength: 100, dpLength: 600, spm: 60
}, surfZeroRef);

// String = 100*0.02 + 100*0.03 + 600*0.06 = 2 + 3 + 36 = 41 bbl -> 410 stks
// OH [0..800] = DC 100*0.50 + HWDP 100*0.55 + DP 600*0.55 = 50 + 55 + 330 = 435 bbl -> 4350 stks
// Cased = 0 bbl -> 0 stks; Total = 41 + 435 = 476 bbl -> 4760 stks
assert.ok(Math.abs(land26ZeroRes.stringVolume - 41) < 1e-6, `Land 26" string vol expected 41, got ${land26ZeroRes.stringVolume}`);
assert.ok(Math.abs(land26ZeroRes.openHoleVolume - 435) < 1e-6, `Land 26" OH vol expected 435, got ${land26ZeroRes.openHoleVolume}`);
assert.strictEqual(land26ZeroRes.casingAnnularVolume, 0, 'Land 26" cased volume must be 0');
assert.strictEqual(land26ZeroRes.shoeToSurfaceStrokes, 0, 'Land 26" shoe-to-surface strokes must be 0');
assert.ok(Math.abs(land26ZeroRes.annularVolume - 435) < 1e-6, 'Land 26" total annulus equals full open hole');
assert.ok(Math.abs(land26ZeroRes.bitToShoeStrokes - 4350) < 1e-6, 'Land 26" Bit->Surface strokes expected 4350');
assert.ok(Math.abs(land26ZeroRes.bottomsUpStrokes - land26ZeroRes.bitToShoeStrokes) < 1e-6, 'Land 26" Bottoms-Up equals full OH strokes');
assert.ok(Math.abs(land26ZeroRes.totalCycleStrokes - (land26ZeroRes.surfaceToBitStrokes + land26ZeroRes.bottomsUpStrokes)) < 1e-6);

// Jackup 36" with NO Air Gap / Water Depth entered -> OH [0..800] = 435 bbl
const jackup36NoElevRes = WellControlEngine.calculateVolumesAndStrokes({
  flowType: 'surface', rigType: 'JACKUP', holeSize: 36,
  holeTVD: 800, holeMD: 800, shoeTVD: 0, shoeMD: 0,
  airGap: 0, waterDepth: 0,
  dcLength: 100, hwdpLength: 100, dpLength: 600, spm: 60
}, surfZeroRef);
assert.ok(Math.abs(jackup36NoElevRes.openHoleVolume - 435) < 1e-6, 'Jackup 36" without elevations treats [0..800] as OH');
assert.strictEqual(jackup36NoElevRes.casingAnnularVolume, 0);
assert.strictEqual(jackup36NoElevRes.shoeToSurfaceStrokes, 0);

// Jackup 36" WITH Air Gap = 25m, Water Depth = 100m (seabed = 125m) -> OH [125..800] = 50 + 55 + 475*0.55 = 366.25 bbl
const jackup36ElevRes = WellControlEngine.calculateVolumesAndStrokes({
  flowType: 'surface', rigType: 'JACKUP', holeSize: 36,
  holeTVD: 800, holeMD: 800, shoeTVD: 0, shoeMD: 0,
  airGap: 25, waterDepth: 100,
  dcLength: 100, hwdpLength: 100, dpLength: 600, spm: 60
}, surfZeroRef);
assert.ok(Math.abs(jackup36ElevRes.openHoleVolume - 366.25) < 1e-6, `Jackup 36" with seabed=125 OH expected 366.25, got ${jackup36ElevRes.openHoleVolume}`);
assert.strictEqual(jackup36ElevRes.casingAnnularVolume, 0);
assert.strictEqual(jackup36ElevRes.shoeToSurfaceStrokes, 0);
assert.ok(Math.abs(jackup36ElevRes.bottomsUpStrokes - 3662.5) < 1e-6);
assert.ok(Number.isFinite(jackup36ElevRes.totalCycleStrokes) && jackup36ElevRes.totalCycleStrokes > 0);

// Jackup 30" WITH Air Gap = 25m, Water Depth = 100m (seabed = 125m), Shoe = 0 -> OH [125..800] = 366.25 bbl
const jackup30ElevRes = WellControlEngine.calculateVolumesAndStrokes({
  flowType: 'surface', rigType: 'JACKUP', holeSize: 30,
  holeTVD: 800, holeMD: 800, shoeTVD: 0, shoeMD: 0,
  airGap: 25, waterDepth: 100,
  dcLength: 100, hwdpLength: 100, dpLength: 600, spm: 60
}, surfZeroRef);
assert.ok(Math.abs(jackup30ElevRes.openHoleVolume - 366.25) < 1e-6, `Jackup 30" with seabed=125 OH expected 366.25, got ${jackup30ElevRes.openHoleVolume}`);
assert.strictEqual(jackup30ElevRes.casingAnnularVolume, 0);

// Jackup 30"/36" WITH Shoe = 400m (> seabed 125m): returns STILL go to seabed (Mudline 125m -> Shoe 400m = 275m DP @ 0.99 = 272.25 bbl, NOT 0..400m = 396 bbl)
const jackup36NonZeroReturnSeabed = WellControlEngine.calculateVolumesAndStrokes({
  flowType: 'surface', rigType: 'JACKUP', holeSize: 36,
  holeTVD: 800, holeMD: 800, shoeTVD: 400, shoeMD: 400,
  airGap: 25, waterDepth: 100,
  dcLength: 100, hwdpLength: 100, dpLength: 600, spm: 60
}, surfZeroRef);
assert.ok(Math.abs(jackup36NonZeroReturnSeabed.openHoleVolume - 215) < 1e-6, 'Jackup 36" OH [400..800] expected 215');
assert.ok(Math.abs(jackup36NonZeroReturnSeabed.casingAnnularVolume - 272.25) < 1e-6, `Jackup 36" returns go to seabed [125..400]=272.25, got ${jackup36NonZeroReturnSeabed.casingAnnularVolume}`);

// 18.4 Top-Hole Spud Kill Sheet / BOP visibility predicate (Surface Stack)
assert.strictEqual(typeof WellControlEngine.isTopHoleSpud, 'function', 'isTopHoleSpud exported');
assert.strictEqual(WellControlEngine.isTopHoleSpud({ flowType: 'surface', shoeTVD: '0', shoeMD: '0' }), true, '0/0 is top-hole spud');
assert.strictEqual(WellControlEngine.isTopHoleSpud({ flowType: 'surface', shoeTVD: '', shoeMD: '' }), true, 'blank/blank is top-hole spud');
assert.strictEqual(WellControlEngine.isTopHoleSpud({ flowType: 'surface', shoeTVD: '200', shoeMD: '0' }), true, '200/0 is top-hole spud');
assert.strictEqual(WellControlEngine.isTopHoleSpud({ flowType: 'surface', shoeTVD: '0', shoeMD: '200' }), true, '0/200 is top-hole spud');
assert.strictEqual(WellControlEngine.isTopHoleSpud({ flowType: 'surface', shoeTVD: '200', shoeMD: '200' }), false, '200/200 shows Kill Sheet');
assert.strictEqual(WellControlEngine.isTopHoleSpud({ flowType: 'subsea', shoeTVD: '0', shoeMD: '0' }), false, 'Subsea handled by riserless/with-riser flags');

// 18.5 Hide Casing Annular Capacity card (>= 30") & zeroed casingAnnular engine safety
assert.strictEqual(typeof WellControlEngine.shouldHideCasingCapacityCard, 'function', 'shouldHideCasingCapacityCard exported');
assert.strictEqual(WellControlEngine.shouldHideCasingCapacityCard('42'), true, '42" hides Casing Annular Capacity');
assert.strictEqual(WellControlEngine.shouldHideCasingCapacityCard(36), true, '36" hides Casing Annular Capacity');
assert.strictEqual(WellControlEngine.shouldHideCasingCapacityCard('32.5'), true, 'Custom 32.5" >= 30 hides Casing Annular Capacity');
assert.strictEqual(WellControlEngine.shouldHideCasingCapacityCard('30'), true, '30" hides Casing Annular Capacity (top-hole >= 30)');
assert.strictEqual(WellControlEngine.shouldHideCasingCapacityCard('26'), false, '26" keeps Casing Annular Capacity');
assert.strictEqual(WellControlEngine.shouldHideCasingCapacityCard('17.5'), false, '17.5" keeps Casing Annular Capacity');
assert.strictEqual(WellControlEngine.shouldHideCasingCapacityCard('12.25'), false, '12.25" keeps Casing Annular Capacity');
assert.strictEqual(WellControlEngine.shouldHideCasingCapacityCard('8.5'), false, '8.5" keeps Casing Annular Capacity');

// Engine safely calculates with casingAnnular defaulted to 0 for > 30" top-hole
const zeroCasRef = {
  capacities: { DC: 0.02, HWDP: 0.03, DP: 0.06 },
  openHoleAnnular: { DC: 0.90, HWDP: 0.95, DP: 0.95 },
  casingAnnular: { DC: 0, DC2: 0, DC3: 0, HWDP: 0, DP: 0, DP2: 0, DP3: 0 },
  riserAnnular: 0,
  chokeCapacity: 0,
  pumpOutput: 0.1
};
const jackup36ZeroCas = WellControlEngine.calculateVolumesAndStrokes({
  flowType: 'surface', rigType: 'JACKUP', holeSize: 36,
  holeTVD: 800, holeMD: 800, shoeTVD: 0, shoeMD: 0,
  dcLength: 100, hwdpLength: 100, dpLength: 600, spm: 60
}, zeroCasRef);
assert.strictEqual(jackup36ZeroCas.casingAnnularVolume, 0);
assert.ok(jackup36ZeroCas.openHoleVolume > 0 && Number.isFinite(jackup36ZeroCas.totalCycleStrokes));

const riserless42ZeroCas = WellControlEngine.calculateMarineSegmentVolumes({
  holeSize: 42, casingID: 34, airGap: 25, waterDepth: 300, seabedDepth: 325,
  returnsMode: 'riserless', hasRiser: false, holeMD: 800, shoeMD: 0,
  dcLength: 100, hwdpLength: 50, dpLength: 650, pumpOutput: 0.1176, spm: 60
}, zeroCasRef, { useRefCapacities: true });
assert.strictEqual(riserless42ZeroCas.volumes.casedAnnularVolume, 0);
assert.strictEqual(riserless42ZeroCas.volumes.casedGeometricVolume, 0);
assert.ok(riserless42ZeroCas.volumes.openHoleAnnularVolume > 0 && Number.isFinite(riserless42ZeroCas.strokes.totalCycleStrokes));

console.log('PASSED: Surface Stack top-hole zero-shoe (Land > 20" & Jackup > 30") verified!\n');

console.log('====================================================');
console.log('   ALL WELL CONTROL REGRESSION TESTS PASSED!        ');
console.log('====================================================');
