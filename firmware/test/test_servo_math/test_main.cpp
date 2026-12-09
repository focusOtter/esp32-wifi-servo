#include <unity.h>

#include "servo_math.h"

using servo::PulseLimits;

void setUp() {}
void tearDown() {}

static void test_angle_endpoints_map_to_limits() {
  const PulseLimits l{600, 2300};
  TEST_ASSERT_EQUAL_UINT16(600, servo::angleToPulseUs(0, l));
  TEST_ASSERT_EQUAL_UINT16(2300, servo::angleToPulseUs(180, l));
  TEST_ASSERT_EQUAL_UINT16(1450, servo::angleToPulseUs(90, l));
}

static void test_angle_rounds_to_nearest_us() {
  const PulseLimits l{1000, 2000};
  TEST_ASSERT_EQUAL_UINT16(1006, servo::angleToPulseUs(1, l));  // 1005.56
  TEST_ASSERT_EQUAL_UINT16(1500, servo::angleToPulseUs(90, l));
}

static void test_angle_out_of_range_is_clamped() {
  const PulseLimits l{1000, 2000};
  TEST_ASSERT_EQUAL_UINT16(1000, servo::angleToPulseUs(-5, l));
  TEST_ASSERT_EQUAL_UINT16(2000, servo::angleToPulseUs(500, l));
}

static void test_clamp_pulse() {
  const PulseLimits g{500, 2400};
  TEST_ASSERT_EQUAL_UINT16(500, servo::clampPulseUs(100, g));
  TEST_ASSERT_EQUAL_UINT16(2400, servo::clampPulseUs(3000, g));
  TEST_ASSERT_EQUAL_UINT16(1500, servo::clampPulseUs(1500, g));
  TEST_ASSERT_EQUAL_UINT16(500, servo::clampPulseUs(-1, g));
}

static void test_duty_at_50hz_14bit() {
  TEST_ASSERT_EQUAL_UINT32(1229, servo::pulseUsToDuty(1500, 20000, 14));  // 1228.7
  TEST_ASSERT_EQUAL_UINT32(410, servo::pulseUsToDuty(500, 20000, 14));    // 409.6
  TEST_ASSERT_EQUAL_UINT32(1966, servo::pulseUsToDuty(2400, 20000, 14));  // 1966.0
}

int main() {
  UNITY_BEGIN();
  RUN_TEST(test_angle_endpoints_map_to_limits);
  RUN_TEST(test_angle_rounds_to_nearest_us);
  RUN_TEST(test_angle_out_of_range_is_clamped);
  RUN_TEST(test_clamp_pulse);
  RUN_TEST(test_duty_at_50hz_14bit);
  return UNITY_END();
}
