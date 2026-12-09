#pragma once

// Strict RFC 8259 syntax check. ArduinoJson is lenient (unquoted keys, single
// quotes, comments, trailing text), so /ws frames are checked here first to
// reject anything a browser's JSON.parse would reject.

#include <stddef.h>

namespace servo {
namespace json_strict {

class Checker {
 public:
  Checker(const char *text, size_t len) : p_(text), end_(text + len) {}

  bool document() {
    ws();
    if (!value(0)) return false;
    ws();
    return p_ == end_;
  }

 private:
  static constexpr int kMaxDepth = 8;
  const char *p_;
  const char *end_;

  bool more() const { return p_ < end_; }
  char peek() const { return more() ? *p_ : '\0'; }
  static bool digit(char c) { return c >= '0' && c <= '9'; }
  static bool hex(char c) { return digit(c) || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F'); }

  void ws() {
    while (more() && (*p_ == ' ' || *p_ == '\t' || *p_ == '\n' || *p_ == '\r')) p_++;
  }

  bool literal(const char *word) {
    for (; *word; word++, p_++) {
      if (!more() || *p_ != *word) return false;
    }
    return true;
  }

  bool string() {
    p_++;  // opening quote
    while (more()) {
      const unsigned char c = static_cast<unsigned char>(*p_++);
      if (c == '"') return true;
      if (c < 0x20) return false;
      if (c != '\\') continue;
      if (!more()) return false;
      const char e = *p_++;
      if (e == 'u') {
        for (int i = 0; i < 4; i++) {
          if (!more() || !hex(*p_++)) return false;
        }
      } else if (e != '"' && e != '\\' && e != '/' && e != 'b' && e != 'f' && e != 'n' && e != 'r' &&
                 e != 't') {
        return false;
      }
    }
    return false;
  }

  bool digits() {
    if (!digit(peek())) return false;
    while (digit(peek())) p_++;
    return true;
  }

  bool number() {
    if (peek() == '-') p_++;
    if (peek() == '0') {
      p_++;
    } else if (!digits()) {
      return false;
    }
    if (peek() == '.') {
      p_++;
      if (!digits()) return false;
    }
    if (peek() == 'e' || peek() == 'E') {
      p_++;
      if (peek() == '+' || peek() == '-') p_++;
      if (!digits()) return false;
    }
    return true;
  }

  bool container(int depth, char close, bool isObject) {
    if (depth >= kMaxDepth) return false;
    p_++;  // opening bracket
    ws();
    if (peek() == close) {
      p_++;
      return true;
    }
    while (true) {
      if (isObject) {
        if (peek() != '"' || !string()) return false;
        ws();
        if (peek() != ':') return false;
        p_++;
        ws();
      }
      if (!value(depth + 1)) return false;
      ws();
      if (peek() == ',') {
        p_++;
        ws();
        continue;
      }
      if (peek() != close) return false;
      p_++;
      return true;
    }
  }

  bool value(int depth) {
    switch (peek()) {
      case '{': return container(depth, '}', true);
      case '[': return container(depth, ']', false);
      case '"': return string();
      case 't': return literal("true");
      case 'f': return literal("false");
      case 'n': return literal("null");
      default: return number();
    }
  }
};

}  // namespace json_strict

inline bool isStrictJson(const char *text, size_t len) { return json_strict::Checker(text, len).document(); }

}  // namespace servo
