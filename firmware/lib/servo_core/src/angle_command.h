#pragma once

// Parses one /ws text frame. The contract (docs/PLAN.md) is a JSON object
// with an integer "angle" from 0 to 180; anything else is rejected so the
// servo does not move. Matches the page's mock server: 90 and 90.0 are the
// same JSON number, extra fields are ignored.

#include <ArduinoJson.h>
#include <math.h>
#include <stddef.h>

#include "json_strict.h"
#include "servo_math.h"

namespace servo {

enum class AngleParse { Ok, TooLong, InvalidJson, NotObject, MissingAngle, NotInteger, OutOfRange };

constexpr size_t kMaxCommandBytes = 128;

inline const char *angleParseName(AngleParse r) {
  switch (r) {
    case AngleParse::Ok: return "ok";
    case AngleParse::TooLong: return "too_long";
    case AngleParse::InvalidJson: return "invalid_json";
    case AngleParse::NotObject: return "not_object";
    case AngleParse::MissingAngle: return "missing_angle";
    case AngleParse::NotInteger: return "not_integer";
    case AngleParse::OutOfRange: return "out_of_range";
  }
  return "unknown";
}

inline AngleParse parseAngleCommand(const char *text, size_t len, int &angleOut) {
  if (len > kMaxCommandBytes) return AngleParse::TooLong;
  if (!isStrictJson(text, len)) return AngleParse::InvalidJson;
  JsonDocument doc;
  if (deserializeJson(doc, text, len) != DeserializationError::Ok) return AngleParse::InvalidJson;
  if (!doc.is<JsonObject>()) return AngleParse::NotObject;
  JsonVariant angle = doc["angle"];
  if (angle.isNull()) return AngleParse::MissingAngle;
  if (angle.is<bool>() || !(angle.is<long long>() || angle.is<double>())) return AngleParse::NotInteger;
  const double value = angle.as<double>();
  if (!isfinite(value) || floor(value) != value) return AngleParse::NotInteger;
  if (value < kMinAngle || value > kMaxAngle) return AngleParse::OutOfRange;
  angleOut = static_cast<int>(value);
  return AngleParse::Ok;
}

}  // namespace servo
