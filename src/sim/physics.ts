import { getVehicleProfile, type VehicleProfile } from '../data/vehicleProfiles';
import { ControlInputs, GearMode, ManualGear, TransmissionMode, VehicleTelemetry, WeatherType } from './types';

const MANUAL_MAX_SPEEDS = [0, 42, 78, 116, 165, 260];
const MANUAL_TORQUE = [0, 1, 0.75, 0.55, 0.4, 0.3];
const GEAR_MAX_SPEEDS = [0, 42, 74, 112, 152, 194, 235, 260, 285];

export class VehiclePhysics {
  public x = 0;
  public z = 0;
  public heading = 0; // 0 = facing -Z
  public speedMs = 0; // signed longitudinal speed m/s (+ = forward along heading)
  public steeringAngle = 0; // radians (+ = turn left, - = turn right)
  public rpm = 820;
  public gear: GearMode = 'P';
  public autoGearStep = 1;
  public manualGear: ManualGear = 'N';
  public clutchEngagement = 0;
  public clutchPressed = false;
  public stalled = false;
  private stallTime = 0;
  public fuelPercent = 88;
  public pitchAngle = 0;
  public rollAngle = 0;
  public wheelSpinAngle = 0;
  public distanceMeters = 0;

  constructor(private readonly profile: VehicleProfile = getVehicleProfile(), public readonly transmission: TransmissionMode = 'automatic') {
    if (transmission === 'manual') this.gear = 'N';
  }
  private get wheelbase() { return this.profile.wheelbase; }
  private get maxSteer() { return this.profile.steering; }

  public reset(startX: number, startZ: number, startHeading: number): void {
    this.x = startX;
    this.z = startZ;
    this.heading = startHeading;
    this.speedMs = 0;
    this.steeringAngle = 0;
    this.rpm = 820;
    this.gear = this.transmission === 'manual' ? 'N' : 'P';
    this.autoGearStep = 1;
    this.manualGear = 'N';
    this.clutchEngagement = 0;
    this.clutchPressed = false;
    this.stalled = false;
    this.stallTime = 0;
    this.pitchAngle = 0;
    this.rollAngle = 0;
    this.distanceMeters = 0;
  }

  public setManualGear(next: ManualGear, clutch: boolean): boolean {
    if (this.transmission !== 'manual' || !clutch) return false;
    if (next === 'R' && Math.abs(this.speedMs) > 0.8) return false;
    if (typeof next === 'number' && this.speedMs < -0.8) return false;
    if (typeof next === 'number' && Math.abs(this.speedMs * 3.6) > MANUAL_MAX_SPEEDS[next] * 1.08) return false;
    this.manualGear = next;
    this.gear = typeof next === 'number' ? 'D' : next;
    this.clutchEngagement = 0;
    this.stallTime = 0;
    return true;
  }

  public setGear(nextGear: GearMode): boolean {
    if (this.transmission === 'manual') return false;
    const speedKmh = Math.abs(this.speedMs * 3.6);
    if (nextGear === 'P' && speedKmh > 4) return false;
    if ((nextGear === 'R' && this.speedMs > 1.5) || (nextGear === 'D' && this.speedMs < -1.5)) {
      return false;
    }
    this.gear = nextGear;
    return true;
  }

  public step(
    dt: number,
    inputs: ControlInputs,
    weather: WeatherType,
    handbrakeEngaged: boolean,
    engineRunning: boolean
  ): { lateralSlip: number; brakingDecel: number } {
    const clampedDt = Math.min(dt, 0.05);

    // Weather friction coefficient (PDF p. 71: wet/foggy roads significantly lengthen braking distance)
    const gripFactor = weather === 'rain' ? 0.72 : weather === 'fog' ? 0.84 : 1.0;

    // 1. Steering response (speed-sensitive Ackermann)
    const speedKmh = Math.abs(this.speedMs * 3.6);
    const speedSteerScale = Math.max(0.28, 1.0 - speedKmh / 190);
    const targetSteer =
      inputs.steerTarget !== null
        ? inputs.steerTarget * this.maxSteer * speedSteerScale
        : inputs.steerInput * this.maxSteer * speedSteerScale;

    const steerRate = inputs.steerTarget !== null ? 9.5 : Math.abs(targetSteer) > 0.01 ? 3.8 : 5.4;
    this.steeringAngle += (targetSteer - this.steeringAngle) * Math.min(1, steerRate * clampedDt);

    // 2. Longitudinal acceleration & braking
    const manual = this.transmission === 'manual';
    this.clutchPressed = Boolean(inputs.clutch);
    let driveForce = 0;
    if (manual) {
      this.clutchEngagement = this.clutchPressed ? 0 : Math.min(1, this.clutchEngagement + clampedDt * 1.45);
      const gear = this.manualGear;
      const driving = gear !== 'N';
      const lowSpeed = speedKmh < (typeof gear === 'number' ? gear === 1 ? 3 : gear * 6 : 3);
      if (engineRunning && driving && this.clutchEngagement > 0.9 && lowSpeed &&
          (inputs.throttle < 0.2 || handbrakeEngaged || inputs.brake > 0.5 || (typeof gear === 'number' && gear > 1))) {
        this.stallTime += clampedDt;
        if (this.stallTime > 0.65) this.stalled = true;
      } else this.stallTime = 0;
      if (!engineRunning || !driving || this.stalled || this.fuelPercent <= 0) driveForce = 0;
      else if (typeof gear === 'number') {
        const gearCap = Math.min(this.profile.maxSpeedKmh, MANUAL_MAX_SPEEDS[gear]);
        const torque = Math.max(0, 1 - Math.pow(speedKmh / gearCap, 2));
        const coupling = this.clutchEngagement;
        driveForce = inputs.throttle * this.profile.acceleration * MANUAL_TORQUE[gear] * torque * gripFactor * coupling;
        if (inputs.throttle < 0.06 && speedKmh > 6) driveForce -= 0.65 * coupling;
      } else if (gear === 'R') {
        driveForce = -inputs.throttle * 3.2 * Math.max(0, 1 - speedKmh / 32) * this.clutchEngagement * gripFactor;
      }
    } else if (engineRunning && this.fuelPercent > 0) {
      if (this.gear === 'D') {
        // Automatic transmission creep (~7 km/h) when brake is released
        if (inputs.throttle > 0.02) {
          const torqueCurve = Math.max(0.35, 1.0 - speedKmh / 270);
          driveForce = inputs.throttle * this.profile.acceleration * torqueCurve * gripFactor;
        } else if (inputs.brake < 0.05 && !handbrakeEngaged && this.speedMs < 2.2) {
          driveForce = 1.45;
        }
      } else if (this.gear === 'R') {
        if (inputs.throttle > 0.02) {
          const revCurve = Math.max(0.2, 1.0 - speedKmh / 48);
          driveForce = -inputs.throttle * 4.4 * revCurve * gripFactor;
        } else if (inputs.brake < 0.05 && !handbrakeEngaged && this.speedMs > -1.8) {
          driveForce = -1.1;
        }
      }
    }

    // Braking & rolling resistance
    const aeroDrag = 0.00042 * this.speedMs * Math.abs(this.speedMs);
    const rollingDrag = this.speedMs !== 0 ? Math.sign(this.speedMs) * 0.22 : 0;
    const brakePower = (inputs.brake * 10.2 + (handbrakeEngaged || this.gear === 'P' ? 12.5 : 0)) * gripFactor;

    const prevSpeed = this.speedMs;
    this.speedMs += (driveForce - aeroDrag - rollingDrag) * clampedDt;
    if (manual && Math.sign(prevSpeed) !== Math.sign(this.speedMs) && Math.abs(driveForce) < 0.7) this.speedMs = 0;

    if (brakePower > 0.05) {
      const decel = brakePower * clampedDt;
      if (Math.abs(this.speedMs) <= decel) {
        this.speedMs = 0;
      } else {
        this.speedMs -= Math.sign(this.speedMs) * decel;
      }
    }

    // Clamp direction strictly to selected gear
    if (this.gear === 'D' && this.speedMs < 0) this.speedMs = 0;
    if (this.gear === 'R' && this.speedMs > 0) this.speedMs = 0;
    if (this.gear === 'P') this.speedMs = 0;

    // Max speeds
    const maxSpeed = this.profile.maxSpeedKmh / 3.6;
    if (this.speedMs > maxSpeed) this.speedMs = maxSpeed;
    if (this.speedMs < -12.5) this.speedMs = -12.5; // 45 km/h reverse cap

    // 3. Bicycle kinematics integration
    if (Math.abs(this.speedMs) > 0.01) {
      const angularVel = (this.speedMs / this.wheelbase) * Math.tan(this.steeringAngle);
      this.heading += angularVel * clampedDt;
      const forwardX = -Math.sin(this.heading);
      const forwardZ = -Math.cos(this.heading);
      this.x += forwardX * this.speedMs * clampedDt;
      this.z += forwardZ * this.speedMs * clampedDt;
      const stepDist = Math.abs(this.speedMs * clampedDt);
      this.distanceMeters += stepDist;
      this.wheelSpinAngle -= (this.speedMs * clampedDt) / (0.35 * this.profile.scale[1]);
    }

    // 4. Simulated 8-speed M Steptronic RPM & gear step
    const absKmh = Math.abs(this.speedMs * 3.6);
    if (manual) {
      const gear = this.manualGear;
      const freeRpm = 820 + inputs.throttle * 4900;
      const cap = typeof gear === 'number' ? MANUAL_MAX_SPEEDS[gear] : 32;
      const wheelRpm = Math.max(800, Math.min(7000, absKmh / cap * 6500));
      const coupled = gear === 'N' ? 0 : this.clutchEngagement;
      const targetRpm = engineRunning && !this.stalled ? freeRpm * (1 - coupled) + wheelRpm * coupled : 0;
      this.autoGearStep = typeof gear === 'number' ? gear : 1;
      this.rpm += (targetRpm - this.rpm) * Math.min(1, 7 * clampedDt);
    } else if (this.gear === 'D') {
      let step = 1;
      for (let g = 1; g <= 8; g++) {
        if (absKmh <= GEAR_MAX_SPEEDS[g]) {
          step = g;
          break;
        }
      }
      this.autoGearStep = step;
      const prevMax = GEAR_MAX_SPEEDS[step - 1] * 0.72;
      const curMax = GEAR_MAX_SPEEDS[step];
      const ratio = Math.min(1, Math.max(0, (absKmh - prevMax) / Math.max(10, curMax - prevMax)));
      const targetRpm = engineRunning ? 950 + ratio * 5600 + inputs.throttle * 650 : 0;
      this.rpm += (targetRpm - this.rpm) * Math.min(1, 8 * clampedDt);
    } else if (this.gear === 'R') {
      this.autoGearStep = 1;
      const targetRpm = engineRunning ? 950 + (absKmh / 45) * 4200 + inputs.throttle * 500 : 0;
      this.rpm += (targetRpm - this.rpm) * Math.min(1, 8 * clampedDt);
    } else {
      this.autoGearStep = 1;
      const revTarget = engineRunning ? 820 + inputs.throttle * 4400 : 0;
      this.rpm += (revTarget - this.rpm) * Math.min(1, 7 * clampedDt);
    }

    // Fuel consumption
    if (engineRunning && this.fuelPercent > 0) {
      const rate = 0.0015 + (inputs.throttle * 0.012 + absKmh * 0.00012);
      this.fuelPercent = Math.max(0, this.fuelPercent - rate * clampedDt);
    }

    // Suspension pitch & roll
    const accelLong = (this.speedMs - prevSpeed) / Math.max(0.001, clampedDt);
    const targetPitch = Math.max(-0.045, Math.min(0.045, accelLong * 0.0045));
    const lateralAcc = this.speedMs * (this.speedMs / this.wheelbase) * Math.tan(this.steeringAngle);
    const targetRoll = Math.max(-0.055, Math.min(0.055, lateralAcc * 0.006));
    this.pitchAngle += (targetPitch - this.pitchAngle) * Math.min(1, 10 * clampedDt);
    this.rollAngle += (targetRoll - this.rollAngle) * Math.min(1, 10 * clampedDt);

    return {
      lateralSlip: Math.abs(lateralAcc) / (9.81 * gripFactor),
      brakingDecel: Math.max(0, -accelLong),
    };
  }

  public fillTelemetry(base: VehicleTelemetry): void {
    base.x = this.x;
    base.z = this.z;
    base.heading = this.heading;
    base.speedKmh = Math.round(Math.abs(this.speedMs * 3.6));
    base.rpm = Math.round(this.rpm);
    base.gear = this.gear;
    base.autoGearStep = this.autoGearStep;
    base.manualGear = this.transmission === 'manual' ? this.manualGear : undefined;
    base.clutchPressed = this.transmission === 'manual' ? this.clutchPressed : undefined;
    base.clutchEngagement = this.transmission === 'manual' ? this.clutchEngagement : undefined;
    base.steeringAngle = this.steeringAngle;
    base.fuelPercent = Number(this.fuelPercent.toFixed(1));
    base.distanceMeters = Math.round(this.distanceMeters);
  }
}
