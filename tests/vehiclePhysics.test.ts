import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VehiclePhysics } from '../src/sim/physics';
import { VEHICLE_PROFILES, VEHICLE_STYLE } from '../src/data/vehicleProfiles';
import type { ControlInputs } from '../src/sim/types';

const base: ControlInputs = { throttle: 1, brake: 0, handbrake: false, steerInput: 0, steerTarget: null };
function run(p: VehiclePhysics, seconds: number, patch: Partial<ControlInputs> = {}) {
  for (let i=0;i<Math.round(seconds/.05);i++) p.step(.05,{...base,...patch},'sunny',false,true);
}
for(const profile of Object.values(VEHICLE_PROFILES)){
  test(profile.name+' manual clutch, shifts, reverse and stalling',()=>{
    const p=new VehiclePhysics(profile,'manual');
    p.reset(0,0,0);
    assert.equal(p.manualGear,'N');
    assert.equal(p.setManualGear(1,false),false);
    assert(p.setManualGear(1,true));
    run(p,1,{clutch:true});
    assert.equal(p.speedMs,0);
    run(p,4);
    assert(p.speedMs>0&&!p.stalled);
    const speed=p.speedMs;
    assert(!p.setManualGear('R',true));
    assert(p.setManualGear(2,true));
    run(p,1,{clutch:true});
    run(p,4);
    assert(p.speedMs>speed);
    assert(p.setManualGear('N',true));
    run(p,10,{throttle:0,brake:1});
    assert(Math.abs(p.speedMs)<.1);
    assert(p.setManualGear('R',true));
    run(p,3);
    assert(p.speedMs<0);
    p.reset(0,0,0);
    assert(p.setManualGear(1,true));
    run(p,3,{throttle:0});
    assert(p.stalled);
  });
  test(profile.name+' automatic acceleration, braking, speed cap',()=>{
    const p=new VehiclePhysics(profile);
    assert(p.setGear('D'));
    run(p,4);
    assert(p.speedMs>0);
    run(p,120);
    assert(p.speedMs*3.6<=profile.maxSpeedKmh+.01);
    run(p,20,{throttle:0,brake:1});
    assert(Math.abs(p.speedMs)<.1);
  });
}
test('six distinct visual and synthesized engine profiles',()=>{
  assert.equal(Object.keys(VEHICLE_STYLE).length,6);
  assert.equal(new Set(Object.values(VEHICLE_STYLE).map(style=>JSON.stringify(style.sound))).size,6);
});
