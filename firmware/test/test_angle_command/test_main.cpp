#include <string.h>
#include <unity.h>

#include "angle_command.h"

using servo::AngleParse;
using servo::parseAngleCommand;

static AngleParse parse(const char *text, int &angle) { return parseAngleCommand(text, strlen(text), angle); }

static void expectOk(const char *text, int expected) {
  int angle = -1;
  TEST_ASSERT_EQUAL_MESSAGE((int)AngleParse::Ok, (int)parse(text, angle), text);
  TEST_ASSERT_EQUAL_MESSAGE(expected, angle, text);
}

static void expectReject(const char *text, AngleParse expected) {
  int angle = 1234;
  TEST_ASSERT_EQUAL_MESSAGE((int)expected, (int)parse(text, angle), text);
  TEST_ASSERT_EQUAL_MESSAGE(1234, angle, text);  // output untouched on reject
}

void test_valid_angles() {
  expectOk("{\"angle\":0}", 0);
  expectOk("{\"angle\":90}", 90);
  expectOk("{\"angle\":180}", 180);
  expectOk(" { \"angle\" : 45 } ", 45);
  expectOk("{\"angle\":90.0}", 90);
  expectOk("{\"angle\":45,\"source\":\"slider\"}", 45);
  expectOk("{\"note\":\"a\\\"b\\u00e9\",\"angle\":1e2,\"x\":[true,false,null,-0.5E-1]}", 100);
}

void test_malformed_json() {
  expectReject("", AngleParse::InvalidJson);
  expectReject("{\"angle\":", AngleParse::InvalidJson);
  expectReject("angle=90", AngleParse::InvalidJson);
  expectReject("{angle:90}", AngleParse::InvalidJson);
  expectReject("{'angle':90}", AngleParse::InvalidJson);
  expectReject("{\"angle\":90}garbage", AngleParse::InvalidJson);
  expectReject("{\"angle\":90}{\"angle\":0}", AngleParse::InvalidJson);
  expectReject("{\"angle\":90,}", AngleParse::InvalidJson);
  expectReject("{\"angle\":090}", AngleParse::InvalidJson);
  expectReject("{\"angle\":+90}", AngleParse::InvalidJson);
  expectReject("{\"angle\":NaN}", AngleParse::InvalidJson);
  expectReject("{/*c*/\"angle\":90}", AngleParse::InvalidJson);
  expectReject("{\"angle\":90", AngleParse::InvalidJson);
  expectReject("[[[[[[[[[[90]]]]]]]]]]", AngleParse::InvalidJson);
}

void test_not_object() {
  expectReject("90", AngleParse::NotObject);
  expectReject("[90]", AngleParse::NotObject);
  expectReject("\"90\"", AngleParse::NotObject);
  expectReject("null", AngleParse::NotObject);
}

void test_missing_angle() {
  expectReject("{}", AngleParse::MissingAngle);
  expectReject("{\"Angle\":90}", AngleParse::MissingAngle);
  expectReject("{\"angle\":null}", AngleParse::MissingAngle);
}

void test_non_integer() {
  expectReject("{\"angle\":\"90\"}", AngleParse::NotInteger);
  expectReject("{\"angle\":90.5}", AngleParse::NotInteger);
  expectReject("{\"angle\":true}", AngleParse::NotInteger);
  expectReject("{\"angle\":[90]}", AngleParse::NotInteger);
  expectReject("{\"angle\":{\"v\":90}}", AngleParse::NotInteger);
}

void test_out_of_range() {
  expectReject("{\"angle\":-1}", AngleParse::OutOfRange);
  expectReject("{\"angle\":181}", AngleParse::OutOfRange);
  expectReject("{\"angle\":1e30}", AngleParse::OutOfRange);
  expectReject("{\"angle\":99999999999999999999}", AngleParse::OutOfRange);
}

void test_too_long() {
  char buf[servo::kMaxCommandBytes + 20];
  memset(buf, ' ', sizeof(buf));
  memcpy(buf, "{\"angle\":90}", 12);
  int angle = 1234;
  TEST_ASSERT_EQUAL((int)AngleParse::TooLong, (int)parseAngleCommand(buf, sizeof(buf), angle));
  TEST_ASSERT_EQUAL(1234, angle);
}

void setUp() {}
void tearDown() {}

int main() {
  UNITY_BEGIN();
  RUN_TEST(test_valid_angles);
  RUN_TEST(test_malformed_json);
  RUN_TEST(test_not_object);
  RUN_TEST(test_missing_angle);
  RUN_TEST(test_non_integer);
  RUN_TEST(test_out_of_range);
  RUN_TEST(test_too_long);
  return UNITY_END();
}
