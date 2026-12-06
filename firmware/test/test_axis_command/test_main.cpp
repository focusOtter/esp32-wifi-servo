#include <string.h>
#include <unity.h>

#include "axis_command.h"

using servo::AxisCommand;
using servo::AxisParse;
using servo::kAxisUnset;

static AxisParse parse(const char *text, AxisCommand &cmd) {
  return servo::parseAxisCommand(text, strlen(text), cmd);
}

static void expectOk(const char *text, int pan, int tilt) {
  AxisCommand cmd;
  TEST_ASSERT_EQUAL_MESSAGE((int)AxisParse::Ok, (int)parse(text, cmd), text);
  TEST_ASSERT_EQUAL_MESSAGE(pan, cmd.pan, text);
  TEST_ASSERT_EQUAL_MESSAGE(tilt, cmd.tilt, text);
}

static void expectReject(const char *text, AxisParse expected) {
  AxisCommand cmd;
  cmd.pan = 1234;
  cmd.tilt = 5678;
  TEST_ASSERT_EQUAL_MESSAGE((int)expected, (int)parse(text, cmd), text);
  TEST_ASSERT_EQUAL_MESSAGE(1234, cmd.pan, text);  // output untouched on reject
  TEST_ASSERT_EQUAL_MESSAGE(5678, cmd.tilt, text);
}

void test_single_and_combined_axes() {
  expectOk("{\"pan\":120}", 120, kAxisUnset);
  expectOk("{\"tilt\":45}", kAxisUnset, 45);
  expectOk("{\"pan\":90,\"tilt\":60}", 90, 60);
  expectOk("{\"tilt\":0,\"pan\":180}", 180, 0);
  expectOk("{\"pan\":180,\"tilt\":180}", 180, 180);
  expectOk("{\"pan\":90.0,\"tilt\":1e1,\"source\":\"pad\"}", 90, 10);
}

void test_legacy_angle_is_pan() {
  expectOk("{\"angle\":30}", 30, kAxisUnset);
  expectOk("{\"angle\":0,\"x\":1}", 0, kAxisUnset);
}

void test_angle_must_stand_alone() {
  expectReject("{\"angle\":30,\"pan\":40}", AxisParse::AngleConflict);
  expectReject("{\"angle\":30,\"tilt\":40}", AxisParse::AngleConflict);
  expectReject("{\"angle\":30,\"pan\":40,\"tilt\":50}", AxisParse::AngleConflict);
  expectReject("{\"angle\":30,\"pan\":null}", AxisParse::AngleConflict);
  expectReject("{\"angle\":30,\"tilt\":null}", AxisParse::AngleConflict);
}

void test_one_bad_axis_rejects_frame() {
  expectReject("{\"pan\":90,\"tilt\":181}", AxisParse::OutOfRange);
  expectReject("{\"pan\":-1,\"tilt\":90}", AxisParse::OutOfRange);
  expectReject("{\"pan\":90,\"tilt\":\"45\"}", AxisParse::NotInteger);
  expectReject("{\"pan\":90.5}", AxisParse::NotInteger);
  expectReject("{\"tilt\":true}", AxisParse::NotInteger);
  expectReject("{\"pan\":[90]}", AxisParse::NotInteger);
  expectReject("{\"angle\":181}", AxisParse::OutOfRange);
}

void test_missing_axis() {
  expectReject("{}", AxisParse::MissingAxis);
  expectReject("{\"Pan\":90}", AxisParse::MissingAxis);
  expectReject("{\"pan\":null,\"tilt\":null}", AxisParse::NotInteger);
  expectReject("{\"pan\":90,\"tilt\":null}", AxisParse::NotInteger);
  expectReject("{\"angle\":null}", AxisParse::NotInteger);
}

void test_malformed_and_non_object() {
  expectReject("{pan:90}", AxisParse::InvalidJson);
  expectReject("{\"pan\":90}x", AxisParse::InvalidJson);
  expectReject("{\"pan\":90,}", AxisParse::InvalidJson);
  expectReject("[90,45]", AxisParse::NotObject);
  expectReject("90", AxisParse::NotObject);
}

void test_too_long() {
  char buf[servo::kMaxAxisCommandBytes + 20];
  memset(buf, ' ', sizeof(buf));
  memcpy(buf, "{\"pan\":90}", 10);
  AxisCommand cmd;
  TEST_ASSERT_EQUAL((int)AxisParse::TooLong, (int)servo::parseAxisCommand(buf, sizeof(buf), cmd));
  TEST_ASSERT_EQUAL(kAxisUnset, cmd.pan);
}

void setUp() {}
void tearDown() {}

int main() {
  UNITY_BEGIN();
  RUN_TEST(test_single_and_combined_axes);
  RUN_TEST(test_legacy_angle_is_pan);
  RUN_TEST(test_angle_must_stand_alone);
  RUN_TEST(test_one_bad_axis_rejects_frame);
  RUN_TEST(test_missing_axis);
  RUN_TEST(test_malformed_and_non_object);
  RUN_TEST(test_too_long);
  return UNITY_END();
}
