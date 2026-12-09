#pragma once

// Parses one /ws text frame, contract v2 (docs/PLAN.md): a JSON object with
// "pan" and/or "tilt", each an integer from 0 to 180. Legacy {"angle":N} means
// {"pan":N} and must be sent on its own. A key that is present must hold a
// valid value (null included); any problem rejects the whole frame, so
// neither servo moves. Unknown keys are ignored.

#include <ArduinoJson.h>
#include <math.h>
#include <stddef.h>

#include "json_strict.h"
#include "servo_math.h"

namespace servo {

enum class AxisParse { Ok, TooLong, InvalidJson, NotObject, MissingAxis, NotInteger, OutOfRange, AngleConflict };

constexpr size_t kMaxAxisCommandBytes = 128;
constexpr int kAxisUnset = -1;

struct AxisCommand {
  int pan = kAxisUnset;
  int tilt = kAxisUnset;
};

inline const char *axisParseName(AxisParse r) {
  switch (r) {
    case AxisParse::Ok: return "ok";
    case AxisParse::TooLong: return "too_long";
    case AxisParse::InvalidJson: return "invalid_json";
    case AxisParse::NotObject: return "not_object";
    case AxisParse::MissingAxis: return "missing_axis";
    case AxisParse::NotInteger: return "not_integer";
    case AxisParse::OutOfRange: return "out_of_range";
    case AxisParse::AngleConflict: return "angle_with_pan_or_tilt";
  }
  return "unknown";
}

inline AxisParse parseAxisValue(JsonVariant v, int &out) {
  if (v.is<bool>() || !(v.is<long long>() || v.is<double>())) return AxisParse::NotInteger;
  const double value = v.as<double>();
  if (!isfinite(value) || floor(value) != value) return AxisParse::NotInteger;
  if (value < kMinAngle || value > kMaxAngle) return AxisParse::OutOfRange;
  out = static_cast<int>(value);
  return AxisParse::Ok;
}

inline AxisParse parseAxisCommand(const char *text, size_t len, AxisCommand &out) {
  if (len > kMaxAxisCommandBytes) return AxisParse::TooLong;
  if (!isStrictJson(text, len)) return AxisParse::InvalidJson;
  JsonDocument doc;
  if (deserializeJson(doc, text, len) != DeserializationError::Ok) return AxisParse::InvalidJson;
  if (!doc.is<JsonObject>()) return AxisParse::NotObject;
  JsonVariant angle, pan, tilt;
  bool hasAngle = false, hasPan = false, hasTilt = false;
  for (JsonPair kv : doc.as<JsonObject>()) {
    if (kv.key() == "angle") { angle = kv.value(); hasAngle = true; }
    else if (kv.key() == "pan") { pan = kv.value(); hasPan = true; }
    else if (kv.key() == "tilt") { tilt = kv.value(); hasTilt = true; }
  }
  if (hasAngle && (hasPan || hasTilt)) return AxisParse::AngleConflict;
  if (hasAngle) { pan = angle; hasPan = true; }
  if (!hasPan && !hasTilt) return AxisParse::MissingAxis;

  AxisCommand cmd;
  if (hasPan) {
    const AxisParse r = parseAxisValue(pan, cmd.pan);
    if (r != AxisParse::Ok) return r;
  }
  if (hasTilt) {
    const AxisParse r = parseAxisValue(tilt, cmd.tilt);
    if (r != AxisParse::Ok) return r;
  }
  out = cmd;
  return AxisParse::Ok;
}

}  // namespace servo
