#include <algorithm>
#include <array>
#include <atomic>
#include <chrono>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <exception>
#include <cmath>
#include <cerrno>
#include <cstdio>
#include <direct.h>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <limits>
#include <mutex>
#include <sstream>
#include <stdexcept>
#include <string>
#include <thread>
#include <vector>

#ifdef _WIN32
#include <windows.h>
#include <processthreadsapi.h>
#include <psapi.h>
#endif

namespace fs {
class path {
 public:
  path() = default;
  path(const char* x) : value_(x) {}
  path(std::string x) : value_(std::move(x)) {}
  const std::string& string() const { return value_; }
  bool has_parent_path() const {
    return value_.find_last_of("/\\") != std::string::npos;
  }
  path parent_path() const {
    const auto p = value_.find_last_of("/\\");
    return p == std::string::npos ? path{} : path(value_.substr(0, p));
  }
 private:
  std::string value_;
};
static path operator/(const path& a, const path& b) {
  if (a.string().empty()) return b;
  if (b.string().empty()) return a;
  return path(a.string() + "/" + b.string());
}
static bool exists(const path& p) {
#ifdef _WIN32
  return GetFileAttributesA(p.string().c_str()) != INVALID_FILE_ATTRIBUTES;
#else
  struct stat st{};
  return stat(p.string().c_str(), &st) == 0;
#endif
}
static void create_directories(const path& p) {
  std::string x = p.string();
  if (x.empty()) return;
  for (size_t i = 1; i <= x.size(); ++i) {
    if (i != x.size() && x[i] != '/' && x[i] != '\\') continue;
    const std::string part = x.substr(0, i);
    if (part.size() == 2 && part[1] == ':') continue;
    if (_mkdir(part.c_str()) != 0 && errno != EEXIST)
      throw std::runtime_error("cannot create directory " + part);
  }
}
static void remove(const path& p) {
  if (std::remove(p.string().c_str()) != 0 && errno != ENOENT)
    throw std::runtime_error("cannot remove " + p.string());
}
static void rename(const path& from, const path& to) {
  if (std::rename(from.string().c_str(), to.string().c_str()) != 0)
    throw std::runtime_error("cannot rename " + from.string() + " to " + to.string());
}
}  // namespace fs
using Clock = std::chrono::steady_clock;

static constexpr uint64_t kBlockCycles = 2048;
static constexpr uint64_t kMainBegin = 0;
static constexpr uint64_t kMainEnd = (uint64_t{1} << 47);
static constexpr uint64_t kControlBegin = (uint64_t{1} << 48);
static constexpr uint64_t kControlEnd = kControlBegin + (uint64_t{1} << 47);
static constexpr uint64_t kMainCounterBase = 0;
static constexpr uint64_t kControlCounterBase = (uint64_t{1} << 63);

struct Input {
  bool reset = false;
  bool arm = false;
  bool valid = false;
  uint8_t hold_minus_one = 0;
  uint16_t threshold = 1536;
  uint16_t sample = 0;
  uint16_t delay_ticks = 0;
};

struct Output {
  uint8_t run_length = 0;
  bool alarm = false;
  bool first_trip = false;
  uint8_t first_index = 0;
  bool overflow = false;
  bool cut_active = false;
};

static bool operator==(const Output& a, const Output& b) {
  return a.run_length == b.run_length && a.alarm == b.alarm &&
         a.first_trip == b.first_trip && a.first_index == b.first_index &&
         a.overflow == b.overflow && a.cut_active == b.cut_active;
}

static uint64_t splitmix64(uint64_t x) {
  x += 0x9e3779b97f4a7c15ULL;
  x = (x ^ (x >> 30)) * 0xbf58476d1ce4e5b9ULL;
  x = (x ^ (x >> 27)) * 0x94d049bb133111ebULL;
  return x ^ (x >> 31);
}

static uint64_t mix(uint64_t h, uint64_t v) {
  v = splitmix64(v + 0x517cc1b727220a95ULL);
  h ^= v + 0x9e3779b97f4a7c15ULL + (h << 6) + (h >> 2);
  return h;
}

static std::string hex64(uint64_t x) {
  std::ostringstream s;
  s << std::hex << std::setw(16) << std::setfill('0') << x;
  return s.str();
}

static std::string utc_now() {
  const auto now = std::chrono::system_clock::now();
  const std::time_t t = std::chrono::system_clock::to_time_t(now);
  std::tm tm{};
#ifdef _WIN32
  gmtime_s(&tm, &t);
#else
  gmtime_r(&t, &tm);
#endif
  std::ostringstream s;
  s << std::put_time(&tm, "%Y-%m-%dT%H:%M:%SZ");
  return s.str();
}

static uint64_t unix_seconds() {
  return static_cast<uint64_t>(std::chrono::duration_cast<std::chrono::seconds>(
      std::chrono::system_clock::now().time_since_epoch()).count());
}

static uint64_t process_id() {
#ifdef _WIN32
  return static_cast<uint64_t>(GetCurrentProcessId());
#else
  return 0;
#endif
}

static bool process_alive(uint64_t pid) {
#ifdef _WIN32
  HANDLE h = OpenProcess(SYNCHRONIZE | PROCESS_QUERY_LIMITED_INFORMATION,
                         FALSE, static_cast<DWORD>(pid));
  if (!h) return GetLastError() == ERROR_ACCESS_DENIED;
  const DWORD status = WaitForSingleObject(h, 0);
  CloseHandle(h);
  return status == WAIT_TIMEOUT;
#else
  (void)pid;
  return false;
#endif
}

static double process_cpu_seconds() {
#ifdef _WIN32
  FILETIME create_time{}, exit_time{}, kernel_time{}, user_time{};
  if (!GetProcessTimes(GetCurrentProcess(), &create_time, &exit_time,
                       &kernel_time, &user_time)) return -1.0;
  ULARGE_INTEGER k{}, u{};
  k.LowPart = kernel_time.dwLowDateTime; k.HighPart = kernel_time.dwHighDateTime;
  u.LowPart = user_time.dwLowDateTime; u.HighPart = user_time.dwHighDateTime;
  return static_cast<double>(k.QuadPart + u.QuadPart) / 10000000.0;
#else
  return -1.0;
#endif
}

static std::pair<uint64_t, uint64_t> process_memory_bytes() {
#ifdef _WIN32
  PROCESS_MEMORY_COUNTERS_EX m{}; m.cb = sizeof(m);
  if (!GetProcessMemoryInfo(GetCurrentProcess(),
                            reinterpret_cast<PROCESS_MEMORY_COUNTERS*>(&m), sizeof(m)))
    return {0, 0};
  return {static_cast<uint64_t>(m.WorkingSetSize),
          static_cast<uint64_t>(m.PeakWorkingSetSize)};
#else
  return {0, 0};
#endif
}

static std::string json_escape(const std::string& x) {
  std::ostringstream o;
  for (unsigned char c : x) {
    switch (c) {
      case '\\': o << "\\\\"; break;
      case '"': o << "\\\""; break;
      case '\n': o << "\\n"; break;
      case '\r': o << "\\r"; break;
      case '\t': o << "\\t"; break;
      default:
        if (c < 0x20) o << "\\u" << std::hex << std::setw(4)
                        << std::setfill('0') << static_cast<int>(c) << std::dec;
        else o << c;
    }
  }
  return o.str();
}

class RegisterModel {
 public:
  explicit RegisterModel(bool mutate = false) : mutate_(mutate) {}

  Output tick(const Input& in) {
    const bool old_first_trip = first_trip_;
    if (in.reset) {
      limit_ = 1; active_threshold_ = 1536; valid_count_ = 0;
      run_length_ = 0; alarm_ = false; first_trip_ = false;
      first_index_ = 0; overflow_ = false;
    } else if (in.arm) {
      limit_ = static_cast<uint8_t>((in.hold_minus_one & 15u) + 1u);
      active_threshold_ = in.threshold & 0x1fffu; valid_count_ = 0;
      run_length_ = 0; alarm_ = false; first_trip_ = false;
      first_index_ = 0; overflow_ = false;
    } else {
      first_trip_ = false;
      if (in.valid) {
        if (valid_count_ >= 256) overflow_ = true;
        else ++valid_count_;
        const bool above = mutate_ ? ((in.sample & 0x1fffu) > active_threshold_)
                                   : ((in.sample & 0x1fffu) >= active_threshold_);
        if (!above) run_length_ = 0;
        else if (run_length_ < limit_) {
          ++run_length_;
          if (run_length_ == limit_ && !alarm_) {
            alarm_ = true; first_trip_ = true;
            first_index_ = static_cast<uint8_t>(valid_count_ > 255 ? 255 : valid_count_ - 1);
          }
        }
      }
    }

    if (in.reset || in.arm) {
      active_delay_ = in.delay_ticks & 0x1ffu;
      pending_ = false; remaining_ = 0; cut_latched_ = false;
    } else if (!cut_latched_) {
      if (old_first_trip) {
        if (active_delay_ <= 1) {
          cut_latched_ = true; pending_ = false; remaining_ = 0;
        } else {
          pending_ = true; remaining_ = active_delay_ - 1;
        }
      } else if (pending_) {
        if (remaining_ <= 1) {
          cut_latched_ = true; pending_ = false; remaining_ = 0;
        } else --remaining_;
      }
    }
    return output();
  }

  bool pending() const { return pending_; }

 private:
  Output output() const {
    return Output{run_length_, alarm_, first_trip_, first_index_, overflow_,
                  active_delay_ == 0 ? alarm_ : cut_latched_};
  }
  bool mutate_ = false;
  uint8_t limit_ = 1, run_length_ = 0, first_index_ = 0;
  uint16_t active_threshold_ = 1536, valid_count_ = 0;
  bool alarm_ = false, first_trip_ = false, overflow_ = false;
  uint16_t active_delay_ = 0, remaining_ = 0;
  bool pending_ = false, cut_latched_ = false;
};

// Independent event/deadline model: it records accepted-sample events and a
// physical-tick cut deadline instead of mirroring the implementation registers.
class EventDeadlineReference {
 public:
  Output tick(const Input& in, uint64_t physical_tick) {
    if (in.reset || in.arm) {
      threshold_ = in.reset ? 1536 : (in.threshold & 0x1fffu);
      required_ = in.reset ? 1 : static_cast<uint8_t>((in.hold_minus_one & 15u) + 1u);
      delay_ = in.delay_ticks & 0x1ffu;
      accepted_ = 0; high_streak_ = 0; alarm_event_ = false;
      alarm_index_ = 0; overflow_event_ = false; deadline_valid_ = false;
      deadline_ = 0;
      return Output{};
    }

    bool pulse = false;
    if (in.valid) {
      const uint64_t index = accepted_;
      if (accepted_ < 256) ++accepted_;
      else overflow_event_ = true;
      if ((in.sample & 0x1fffu) < threshold_) {
        high_streak_ = 0;
      } else if (!alarm_event_) {
        ++high_streak_;
        if (high_streak_ >= required_) {
          alarm_event_ = true; pulse = true;
          alarm_index_ = static_cast<uint8_t>(index > 255 ? 255 : index);
          deadline_valid_ = true;
          deadline_ = physical_tick + delay_;
        }
      } else ++high_streak_;
    }
    uint64_t run = high_streak_;
    if (run > required_) run = required_;
    const bool cut = deadline_valid_ && physical_tick >= deadline_;
    return Output{static_cast<uint8_t>(run), alarm_event_, pulse, alarm_index_,
                  overflow_event_, cut};
  }

 private:
  uint16_t threshold_ = 1536, delay_ = 0;
  uint8_t required_ = 1, alarm_index_ = 0;
  uint64_t accepted_ = 0, high_streak_ = 0, deadline_ = 0;
  bool alarm_event_ = false, overflow_event_ = false, deadline_valid_ = false;
};

enum Coverage : size_t {
  C_RESET_ARM_VALID = 0, C_ARM_VALID, C_VALID_PAUSE, C_THRESHOLD_EQUAL,
  C_THRESHOLD_BELOW, C_THRESHOLD_ABOVE, C_DELAY_0, C_DELAY_1, C_DELAY_511,
  C_VALID_256, C_VALID_257, C_FIRST_INDEX_255, C_RESET_PENDING, C_ARM_PENDING,
  C_CROSS_FRAME, C_HOLD_16, C_ALARM, C_FIRST_TRIP, C_OVERFLOW, C_CUT_ACTIVE,
  C_COUNT
};

struct Stats {
  uint64_t blocks = 0, cycles = 0, input_digest = 0, output_digest = 0;
  std::array<uint64_t, C_COUNT> coverage{};
  void add(const Stats& x) {
    blocks += x.blocks; cycles += x.cycles;
    input_digest ^= x.input_digest; output_digest ^= x.output_digest;
    for (size_t i = 0; i < C_COUNT; ++i) coverage[i] += x.coverage[i];
  }
};

struct Profile {
  std::string name;
  uint64_t begin, end, counter_base, seed;
};

static Profile profile_for(const std::string& name) {
  if (name == "main") return {name, kMainBegin, kMainEnd, kMainCounterBase,
                               0x01d7f4c8a5369b2eULL};
  if (name == "control") return {name, kControlBegin, kControlEnd,
                                  kControlCounterBase, 0xb83c2e1704a95d6fULL};
  if (name == "selftest") return {name, (uint64_t{1} << 55),
                                   (uint64_t{1} << 55) + (uint64_t{1} << 40),
                                   (uint64_t{3} << 61), 0x45c392bb1884a7d1ULL};
  throw std::runtime_error("profile must be main, control, or selftest");
}

static Input generated_input(const Profile& p, uint64_t block, uint32_t local) {
  Input in{};
  const uint32_t scenario = static_cast<uint32_t>(block & 15u);
  const uint64_t r = splitmix64(p.seed ^ block ^ (uint64_t{local} * 0xd1342543de82ef95ULL));
  if (local == 0) { in.reset = true; in.arm = true; in.valid = true; return in; }
  if (local == 1) {
    in.arm = true; in.valid = true;
    in.hold_minus_one = static_cast<uint8_t>((r >> 8) & 15u);
    in.threshold = static_cast<uint16_t>((r >> 16) & 0x1fffu);
    in.delay_ticks = static_cast<uint16_t>((r >> 32) & 0x1ffu);
    if (scenario == 0) { in.hold_minus_one = 0; in.threshold = 1536; in.delay_ticks = 0; }
    if (scenario == 1) { in.hold_minus_one = 0; in.threshold = 1536; in.delay_ticks = 1; }
    if (scenario == 2 || scenario == 6 || scenario == 7) {
      in.hold_minus_one = 0; in.threshold = 1536; in.delay_ticks = 511;
    }
    if (scenario == 3 || scenario == 4) { in.hold_minus_one = 0; in.threshold = 1536; }
    if (scenario == 5) { in.hold_minus_one = 15; in.threshold = 4096; }
    return in;
  }
  in.threshold = static_cast<uint16_t>((r >> 17) & 0x1fffu);
  in.delay_ticks = static_cast<uint16_t>((r >> 31) & 0x1ffu);
  in.hold_minus_one = static_cast<uint8_t>((r >> 48) & 15u);
  in.valid = (r & 7u) != 0;
  in.sample = static_cast<uint16_t>((r >> 4) & 0x1fffu);
  switch (scenario) {
    case 0: if (local == 2) { in.valid = true; in.sample = 1536; } break;
    case 1: if (local == 2) { in.valid = true; in.sample = 1536; } break;
    case 2: if (local == 2) { in.valid = true; in.sample = 1536; } break;
    case 3:
      if (local >= 2 && local <= 258) { in.valid = true; in.sample = 0; }
      break;
    case 4:
      if (local >= 2 && local <= 256) { in.valid = true; in.sample = 1535; }
      if (local == 257) { in.valid = true; in.sample = 1536; }
      break;
    case 5:
      if (local >= 2 && local <= 17) { in.valid = true; in.sample = 4096; }
      break;
    case 6:
      if (local == 2) { in.valid = true; in.sample = 1536; }
      if (local == 3) { in.valid = false; }
      if (local == 4) { in.reset = true; in.arm = true; in.valid = true; }
      break;
    case 7:
      if (local == 2) { in.valid = true; in.sample = 1536; }
      if (local == 3) { in.valid = false; }
      if (local == 4) { in.arm = true; in.valid = true; in.threshold = 8191;
                        in.hold_minus_one = 15; in.delay_ticks = 0; }
      break;
    case 8:
      if (local == 2) { in.valid = false; in.sample = 1536; }
      if (local == 3) { in.valid = true; in.sample = 1535; }
      if (local == 4) { in.valid = true; in.sample = 1536; }
      if (local == 5) { in.valid = true; in.sample = 1537; }
      break;
    case 9:
      if (local == 600) { in.arm = true; in.valid = true; in.threshold = 0;
                          in.hold_minus_one = 0; in.delay_ticks = 0; }
      if (local == 601) { in.valid = true; in.sample = 0; }
      break;
    default: break;
  }
  return in;
}

static uint64_t pack_input(const Input& x) {
  return uint64_t(x.reset) | (uint64_t(x.arm) << 1) | (uint64_t(x.valid) << 2) |
      (uint64_t(x.hold_minus_one) << 3) | (uint64_t(x.threshold) << 7) |
      (uint64_t(x.sample) << 20) | (uint64_t(x.delay_ticks) << 33);
}

static uint64_t pack_output(const Output& x) {
  return uint64_t(x.run_length) | (uint64_t(x.alarm) << 5) |
      (uint64_t(x.first_trip) << 6) | (uint64_t(x.first_index) << 7) |
      (uint64_t(x.overflow) << 15) | (uint64_t(x.cut_active) << 16);
}

static std::string input_json(const Input& x) {
  std::ostringstream o;
  o << "{\"reset\":" << x.reset << ",\"arm\":" << x.arm
    << ",\"valid\":" << x.valid << ",\"hold_minus_one\":"
    << unsigned(x.hold_minus_one) << ",\"threshold\":" << x.threshold
    << ",\"sample\":" << x.sample << ",\"delay_ticks\":" << x.delay_ticks << "}";
  return o.str();
}

static std::string output_json(const Output& x) {
  std::ostringstream o;
  o << "{\"run_length\":" << unsigned(x.run_length) << ",\"alarm\":" << x.alarm
    << ",\"first_trip\":" << x.first_trip << ",\"first_index\":"
    << unsigned(x.first_index) << ",\"overflow\":" << x.overflow
    << ",\"cut_active\":" << x.cut_active << "}";
  return o.str();
}

struct Mismatch : public std::runtime_error {
  uint64_t block, global_counter, physical_tick;
  Input input; Output implementation, reference;
  Mismatch(uint64_t b, uint64_t c, uint64_t t, Input i, Output a, Output r)
      : std::runtime_error("differential mismatch"), block(b), global_counter(c),
        physical_tick(t), input(i), implementation(a), reference(r) {}
};

static Stats process_block(const Profile& p, uint64_t block, bool mutate) {
  if (block < p.begin || block >= p.end) throw std::runtime_error("block outside profile range");
  if (block - p.begin > (std::numeric_limits<uint64_t>::max() - p.counter_base) / kBlockCycles)
    throw std::runtime_error("global counter overflow");
  RegisterModel impl(mutate);
  EventDeadlineReference ref;
  Stats s{}; s.blocks = 1; s.cycles = kBlockCycles;
  bool saw_frame = false;
  for (uint32_t local = 0; local < kBlockCycles; ++local) {
    const uint64_t counter = p.counter_base + (block - p.begin) * kBlockCycles + local;
    const Input in = generated_input(p, block, local);
    const bool was_pending = impl.pending();
    const Output a = impl.tick(in);
    const Output b = ref.tick(in, counter);
    volatile uint64_t compare_guard = pack_output(a) ^ pack_output(b);
    if (compare_guard != 0 || !(a == b)) throw Mismatch(block, counter, local, in, a, b);
    s.input_digest = mix(s.input_digest, pack_input(in) ^ counter);
    s.output_digest = mix(s.output_digest, pack_output(a) ^ counter);
    if (in.reset && in.arm && in.valid) ++s.coverage[C_RESET_ARM_VALID];
    if (!in.reset && in.arm && in.valid) ++s.coverage[C_ARM_VALID];
    if (!in.valid && !in.reset && !in.arm) ++s.coverage[C_VALID_PAUSE];
    if (in.valid && in.sample == 1536) ++s.coverage[C_THRESHOLD_EQUAL];
    if (in.valid && in.sample == 1535) ++s.coverage[C_THRESHOLD_BELOW];
    if (in.valid && in.sample == 1537) ++s.coverage[C_THRESHOLD_ABOVE];
    if (in.arm && in.delay_ticks == 0) ++s.coverage[C_DELAY_0];
    if (in.arm && in.delay_ticks == 1) ++s.coverage[C_DELAY_1];
    if (in.arm && in.delay_ticks == 511) ++s.coverage[C_DELAY_511];
    if (local == 257 && (block & 15u) == 3) ++s.coverage[C_VALID_256];
    if (local == 258 && (block & 15u) == 3) ++s.coverage[C_VALID_257];
    if (a.first_trip && a.first_index == 255) ++s.coverage[C_FIRST_INDEX_255];
    if (was_pending && in.reset) ++s.coverage[C_RESET_PENDING];
    if (was_pending && !in.reset && in.arm) ++s.coverage[C_ARM_PENDING];
    if ((in.reset || in.arm) && saw_frame) ++s.coverage[C_CROSS_FRAME];
    if (in.reset || in.arm) saw_frame = true;
    if (in.arm && in.hold_minus_one == 15) ++s.coverage[C_HOLD_16];
    if (a.alarm) ++s.coverage[C_ALARM];
    if (a.first_trip) ++s.coverage[C_FIRST_TRIP];
    if (a.overflow) ++s.coverage[C_OVERFLOW];
    if (a.cut_active) ++s.coverage[C_CUT_ACTIVE];
  }
  return s;
}

static const std::array<const char*, C_COUNT> kCoverageNames = {{
  "reset_arm_valid", "arm_valid", "valid_pause", "threshold_equal",
  "threshold_below", "threshold_above", "delay_0", "delay_1", "delay_511",
  "valid_256", "valid_257", "first_index_255", "reset_while_pending",
  "arm_while_pending", "cross_frame", "hold_16", "alarm", "first_trip",
  "overflow", "cut_active"
}};

struct Options {
  std::string command, profile = "selftest", out, source_sha, compiler_summary;
  uint32_t threads = 1;
  uint64_t blocks = 128, block = 0;
  double active_seconds = 0;
  bool resume = false, mutate = false;
};

static uint64_t to_u64(const std::string& s, const char* name) {
  size_t n = 0; const auto v = std::stoull(s, &n, 0);
  if (n != s.size()) throw std::runtime_error(std::string("invalid ") + name);
  return v;
}

static double to_double(const std::string& s, const char* name) {
  size_t n = 0; const auto v = std::stod(s, &n);
  if (n != s.size() || v <= 0) throw std::runtime_error(std::string("invalid ") + name);
  return v;
}

static Options parse_args(int argc, char** argv) {
  if (argc < 2) throw std::runtime_error("command required: selftest, replay, or run");
  Options o; o.command = argv[1];
  for (int i = 2; i < argc; ++i) {
    const std::string a = argv[i];
    auto value = [&]() -> std::string {
      if (++i >= argc) throw std::runtime_error("missing value for " + a);
      return argv[i];
    };
    if (a == "--profile") o.profile = value();
    else if (a == "--out") o.out = value();
    else if (a == "--threads") o.threads = static_cast<uint32_t>(to_u64(value(), "threads"));
    else if (a == "--blocks") o.blocks = to_u64(value(), "blocks");
    else if (a == "--block") o.block = to_u64(value(), "block");
    else if (a == "--active-seconds") o.active_seconds = to_double(value(), "active-seconds");
    else if (a == "--source-sha") o.source_sha = value();
    else if (a == "--compiler-summary") o.compiler_summary = value();
    else if (a == "--resume") o.resume = true;
    else if (a == "--mutate") o.mutate = true;
    else throw std::runtime_error("unknown argument: " + a);
  }
  if (o.threads == 0 || o.threads > 64) throw std::runtime_error("threads must be 1..64");
  return o;
}

static void ensure_parent(const fs::path& p) {
  if (p.has_parent_path()) fs::create_directories(p.parent_path());
}

static void atomic_write(const fs::path& p, const std::string& data) {
  ensure_parent(p);
  const fs::path temp = p.string() + ".tmp." + std::to_string(process_id());
  { std::ofstream f(temp.string(), std::ios::binary | std::ios::trunc);
    if (!f) throw std::runtime_error("cannot write " + temp.string());
    f << data; f.flush(); if (!f) throw std::runtime_error("write failed " + temp.string()); }
  if (fs::exists(p)) fs::remove(p);
  fs::rename(temp, p);
}

static void save_mismatch(const fs::path& dir, const Mismatch& m,
                          const Options& o, const Profile& p) {
  fs::create_directories(dir);
  std::ostringstream j;
  j << "{\n  \"schema\":1,\n  \"utc\":\"" << utc_now() << "\",\n"
    << "  \"profile\":\"" << p.name << "\",\n  \"block\":" << m.block
    << ",\n  \"blockCycles\":" << kBlockCycles
    << ",\n  \"globalCounterRangeStart\":"
    << (p.counter_base + (m.block - p.begin) * kBlockCycles)
    << ",\n  \"globalCounterRangeEndExclusive\":"
    << (p.counter_base + (m.block - p.begin + 1) * kBlockCycles)
    << ",\n  \"globalCounter\":" << m.global_counter
    << ",\n  \"physicalTickInBlock\":" << m.physical_tick
    << ",\n  \"input\":" << input_json(m.input)
    << ",\n  \"implementation\":" << output_json(m.implementation)
    << ",\n  \"reference\":" << output_json(m.reference)
    << ",\n  \"sourceSha256\":\"" << json_escape(o.source_sha)
    << "\",\n  \"compilerSummary\":\"" << json_escape(o.compiler_summary)
    << "\",\n  \"replayCommand\":\"endurance\\\\controller_endurance.exe replay --profile "
    << p.name << " --block " << m.block << " --source-sha " << json_escape(o.source_sha)
    << " --compiler-summary \\\"" << json_escape(o.compiler_summary) << "\\\"\"\n}\n";
  atomic_write(dir / "failure.json", j.str());
}

static Stats aggregate_blocks(const Profile& p, uint64_t start, uint64_t count,
                              uint32_t threads, bool mutate, const fs::path& fail_dir,
                              const Options& o) {
  std::vector<Stats> parts(threads);
  std::vector<std::thread> workers;
  std::mutex failure_mutex;
  std::exception_ptr failure;
  std::atomic<bool> stop{false};
  for (uint32_t t = 0; t < threads; ++t) {
    workers.emplace_back([&, t] {
      try {
        for (uint64_t i = t; i < count && !stop.load(); i += threads)
          parts[t].add(process_block(p, start + i, mutate));
      } catch (const Mismatch& m) {
        stop.store(true);
        std::lock_guard<std::mutex> lock(failure_mutex);
        if (!failure) { save_mismatch(fail_dir, m, o, p); failure = std::current_exception(); }
      } catch (...) {
        stop.store(true);
        std::lock_guard<std::mutex> lock(failure_mutex);
        if (!failure) failure = std::current_exception();
      }
    });
  }
  for (auto& w : workers) w.join();
  if (failure) std::rethrow_exception(failure);
  Stats total; for (const auto& x : parts) total.add(x); return total;
}

static std::string stats_json(const Stats& s) {
  std::ostringstream j;
  j << "{\"blocks\":" << s.blocks << ",\"cycles\":" << s.cycles
    << ",\"inputDigest\":\"" << hex64(s.input_digest)
    << "\",\"outputDigest\":\"" << hex64(s.output_digest) << "\",\"coverage\":{";
  for (size_t i = 0; i < C_COUNT; ++i) {
    if (i) j << ',';
    j << '"' << kCoverageNames[i] << "\":" << s.coverage[i];
  }
  j << "}}"; return j.str();
}

static int selftest(const Options& o) {
  if (o.out.empty()) throw std::runtime_error("selftest requires --out");
  const Profile p = profile_for("selftest");
  const fs::path out(o.out); fs::create_directories(out);
  const auto t0 = Clock::now();
  const Stats one = aggregate_blocks(p, p.begin, o.blocks, 1, false, out / "unexpected", o);
  const Stats many = aggregate_blocks(p, p.begin, o.blocks, std::min<uint32_t>(4, o.threads),
                                      false, out / "unexpected-parallel", o);
  if (one.blocks != many.blocks || one.cycles != many.cycles ||
      one.input_digest != many.input_digest || one.output_digest != many.output_digest ||
      one.coverage != many.coverage) throw std::runtime_error("parallel deterministic replay differs");
  for (size_t i = 0; i < C_COUNT; ++i)
    if (one.coverage[i] == 0) throw std::runtime_error(std::string("coverage absent: ") + kCoverageNames[i]);
  bool mutation_detected = false;
  try {
    aggregate_blocks(p, p.begin, 16, 1, true, out / "mutation", o);
  } catch (const Mismatch&) { mutation_detected = true; }
  if (!mutation_detected || !fs::exists(out / "mutation" / "failure.json"))
    throw std::runtime_error("mutation was not detected and persisted");
  const double elapsed = std::chrono::duration<double>(Clock::now() - t0).count();
  std::ostringstream j;
  j << "{\n  \"schema\":1,\n  \"result\":\"pass\",\n  \"softwareModels\":true,"
    << "\n  \"blockCycles\":" << kBlockCycles << ",\n  \"elapsedSeconds\":"
    << std::setprecision(12) << elapsed << ",\n  \"mutationDetected\":true,\n  \"stats\":"
    << stats_json(one) << "\n}\n";
  atomic_write(out / "selftest.json", j.str());
  std::cout << j.str(); return 0;
}

static int replay(const Options& o) {
  const Profile p = profile_for(o.profile);
  const uint64_t block = o.block ? o.block : p.begin;
  try {
    const Stats s = process_block(p, block, o.mutate);
    std::cout << stats_json(s) << '\n'; return 0;
  } catch (const Mismatch& m) {
    if (!o.out.empty()) save_mismatch(fs::path(o.out), m, o, p);
    std::cerr << "mismatch block=" << m.block << " tick=" << m.physical_tick << '\n'; return 2;
  }
}

struct ThreadProgress { uint64_t next = 0; Stats stats; };

struct Checkpoint {
  std::string profile, source_sha;
  uint32_t threads = 0;
  double active_seconds = 0;
  std::vector<ThreadProgress> progress;
};

static std::string checkpoint_text(const Checkpoint& c) {
  std::ostringstream o;
  o << "schema 1\nprofile " << c.profile << "\nsource_sha " << c.source_sha
    << "\nthreads " << c.threads << "\nblock_cycles " << kBlockCycles
    << "\nactive_seconds " << std::setprecision(17) << c.active_seconds << '\n';
  for (uint32_t t = 0; t < c.threads; ++t) {
    const auto& x = c.progress[t];
    o << "thread " << t << ' ' << x.next << ' ' << x.stats.blocks << ' '
      << x.stats.cycles << ' ' << x.stats.input_digest << ' ' << x.stats.output_digest;
    for (auto v : x.stats.coverage) o << ' ' << v;
    o << '\n';
  }
  return o.str();
}

static Checkpoint parse_checkpoint(const fs::path& path) {
  std::ifstream f(path.string()); if (!f) throw std::runtime_error("cannot read checkpoint");
  Checkpoint c; std::string key; uint64_t schema = 0, block_cycles = 0;
  while (f >> key) {
    if (key == "schema") f >> schema;
    else if (key == "profile") f >> c.profile;
    else if (key == "source_sha") f >> c.source_sha;
    else if (key == "threads") f >> c.threads;
    else if (key == "block_cycles") f >> block_cycles;
    else if (key == "active_seconds") f >> c.active_seconds;
    else if (key == "thread") {
      uint32_t t; f >> t;
      if (c.progress.empty()) c.progress.resize(c.threads);
      if (t >= c.progress.size()) throw std::runtime_error("checkpoint thread out of range");
      auto& x = c.progress[t];
      f >> x.next >> x.stats.blocks >> x.stats.cycles >> x.stats.input_digest >> x.stats.output_digest;
      for (auto& v : x.stats.coverage) f >> v;
    } else throw std::runtime_error("unknown checkpoint key: " + key);
    if (!f) throw std::runtime_error("malformed checkpoint");
  }
  if (schema != 1 || block_cycles != kBlockCycles || c.threads == 0 ||
      c.progress.size() != c.threads) throw std::runtime_error("checkpoint invariant failed");
  return c;
}

class RunLock {
 public:
  RunLock(const fs::path& out, bool resume) : path_(out / "run.lock") {
    fs::create_directories(out);
    if (fs::exists(path_)) {
      std::ifstream f(path_.string()); std::string key; uint64_t pid = 0;
      f >> key >> pid;
      if (key != "pid" || pid == 0) throw std::runtime_error("malformed run.lock");
      if (process_alive(pid)) throw std::runtime_error("active run.lock process; refusing duplicate");
      if (!resume) throw std::runtime_error("stale run.lock exists; use --resume after inspection");
      fs::rename(path_, out / ("run.lock.stale." + std::to_string(unix_seconds())));
    }
    std::ostringstream x; x << "pid " << process_id() << "\nutc " << utc_now() << '\n';
    atomic_write(path_, x.str());
  }
  ~RunLock() { try { if (fs::exists(path_)) fs::remove(path_); } catch (...) {} }
 private: fs::path path_;
};

static Stats sum_progress(const std::vector<ThreadProgress>& p) {
  Stats s; for (const auto& x : p) s.add(x.stats); return s;
}

static std::string minute_json(const Checkpoint& c, const Profile& p,
                               const std::string& event,
                               const std::string& compiler_summary) {
  const Stats s = sum_progress(c.progress);
  const auto memory = process_memory_bytes();
  std::ostringstream j;
  j << "{\"schema\":1,\"event\":\"" << event << "\",\"utc\":\"" << utc_now()
    << "\",\"profile\":\"" << p.name << "\",\"threads\":" << c.threads
    << ",\"activeWallSeconds\":" << std::setprecision(12) << c.active_seconds
    << ",\"processCpuSeconds\":" << process_cpu_seconds()
    << ",\"workingSetBytes\":" << memory.first
    << ",\"peakWorkingSetBytes\":" << memory.second << ",\"sourceSha256\":\""
    << json_escape(c.source_sha) << "\",\"compilerSummary\":\""
    << json_escape(compiler_summary) << "\",\"stats\":" << stats_json(s)
    << ",\"threadBlocks\":[";
  for (uint32_t t = 0; t < c.threads; ++t) { if (t) j << ','; j << c.progress[t].stats.blocks; }
  j << "]}"; return j.str();
}

#ifdef _WIN32
class SleepGuard {
 public: SleepGuard() { SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED); }
  ~SleepGuard() { SetThreadExecutionState(ES_CONTINUOUS); }
};
#else
class SleepGuard {};
#endif

static int run_long(const Options& o) {
  if (o.out.empty() || o.active_seconds <= 0 || o.source_sha.empty())
    throw std::runtime_error("run requires --out, --active-seconds, and --source-sha");
  const Profile p = profile_for(o.profile);
  const fs::path out(o.out); fs::create_directories(out);
  RunLock run_lock(out, o.resume); SleepGuard sleep_guard;
  Checkpoint cp;
  if (o.resume) {
    cp = parse_checkpoint(out / "checkpoint.txt");
    if (cp.profile != p.name || cp.source_sha != o.source_sha || cp.threads != o.threads)
      throw std::runtime_error("resume configuration/source mismatch");
  } else {
    if (fs::exists(out / "checkpoint.txt")) throw std::runtime_error("checkpoint exists; use --resume");
    cp.profile = p.name; cp.source_sha = o.source_sha; cp.threads = o.threads;
    cp.progress.resize(o.threads);
    for (uint32_t t = 0; t < o.threads; ++t) cp.progress[t].next = p.begin + t;
  }
  for (uint32_t t = 0; t < cp.threads; ++t) {
    if (cp.progress[t].next < p.begin || cp.progress[t].next >= p.end ||
        ((cp.progress[t].next - p.begin) % cp.threads) != t)
      throw std::runtime_error("checkpoint block sequence mismatch");
  }
  std::ofstream log((out / "minutes.jsonl").string(), std::ios::app);
  if (!log) throw std::runtime_error("cannot append minute log");
  std::mutex state_mutex, failure_mutex;
  std::atomic<bool> stop{false}; std::exception_ptr failure;
  std::vector<std::thread> workers;
  for (uint32_t t = 0; t < o.threads; ++t) {
    workers.emplace_back([&, t] {
      try {
        while (!stop.load(std::memory_order_relaxed)) {
          uint64_t block;
          { std::lock_guard<std::mutex> lock(state_mutex); block = cp.progress[t].next; }
          const Stats one = process_block(p, block, false);
          { std::lock_guard<std::mutex> lock(state_mutex);
            cp.progress[t].stats.add(one); cp.progress[t].next += cp.threads;
            if (cp.progress[t].next >= p.end) throw std::runtime_error("profile block range exhausted"); }
        }
      } catch (const Mismatch& m) {
        stop.store(true); std::lock_guard<std::mutex> lock(failure_mutex);
        if (!failure) { save_mismatch(out / "failure", m, o, p); failure = std::current_exception(); }
      } catch (...) {
        stop.store(true); std::lock_guard<std::mutex> lock(failure_mutex);
        if (!failure) failure = std::current_exception();
      }
    });
  }
  const auto start = Clock::now();
  double prior_active = cp.active_seconds;
  double next_record = std::floor(prior_active / 60.0) * 60.0 + 60.0;
  while (!stop.load()) {
    std::this_thread::sleep_for(std::chrono::milliseconds(100));
    const double session = std::chrono::duration<double>(Clock::now() - start).count();
    const double active = prior_active + session;
    if (active >= o.active_seconds) { stop.store(true); break; }
    if (active >= next_record) {
      Checkpoint snap;
      { std::lock_guard<std::mutex> lock(state_mutex); snap = cp; snap.active_seconds = active; }
      atomic_write(out / "checkpoint.txt", checkpoint_text(snap));
      log << minute_json(snap, p, "minute", o.compiler_summary) << '\n'; log.flush();
      next_record += 60.0;
    }
  }
  for (auto& w : workers) w.join();
  const double session = std::chrono::duration<double>(Clock::now() - start).count();
  { std::lock_guard<std::mutex> lock(state_mutex); cp.active_seconds = prior_active + session; }
  atomic_write(out / "checkpoint.txt", checkpoint_text(cp));
  log << minute_json(cp, p, failure ? "failure" : "complete", o.compiler_summary) << '\n'; log.flush();
  if (failure) std::rethrow_exception(failure);
  std::cout << minute_json(cp, p, "complete", o.compiler_summary) << '\n'; return 0;
}

int main(int argc, char** argv) {
  try {
    const Options o = parse_args(argc, argv);
    if (o.command == "selftest") return selftest(o);
    if (o.command == "replay") return replay(o);
    if (o.command == "run") return run_long(o);
    throw std::runtime_error("unknown command: " + o.command);
  } catch (const std::exception& e) {
    std::cerr << "error: " << e.what() << '\n'; return 1;
  }
}
