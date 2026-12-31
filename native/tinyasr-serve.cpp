// tinyasr-serve: keeps one tinyasr model loaded and answers transcription requests on stdin/stdout.
//
// Request (one line):  <b64 language> TAB <beam> TAB <b64 context> TAB <b64 audio>
//   audio: raw mono float32, 16 kHz, little-endian; context: biasing text or empty.
// Response (one line): ok TAB <b64 text>      or      err TAB <b64 message>
//
// The protocol is a line per request because the parent already serializes them: one engine, one request at a time.
// Nothing here is threaded apart from what tinyasr itself splits.

#include <algorithm>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <iostream>
#include <string>
#include <vector>

#include "tinyasr.h"

namespace {

const char *B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

std::string b64_encode(const unsigned char *data, size_t len) {
    std::string out;
    out.reserve((len + 2) / 3 * 4);
    for (size_t i = 0; i < len; i += 3) {
        const unsigned v = static_cast<unsigned>(data[i]) << 16 |
                           (i + 1 < len ? static_cast<unsigned>(data[i + 1]) << 8 : 0) |
                           (i + 2 < len ? static_cast<unsigned>(data[i + 2]) : 0);
        out.push_back(B64[(v >> 18) & 63]);
        out.push_back(B64[(v >> 12) & 63]);
        out.push_back(i + 1 < len ? B64[(v >> 6) & 63] : '=');
        out.push_back(i + 2 < len ? B64[v & 63] : '=');
    }
    return out;
}

std::string b64_encode(const std::string & text) {
    return b64_encode(reinterpret_cast<const unsigned char *>(text.data()), text.size());
}

bool b64_decode(const std::string & in, std::string & out) {
    out.clear();
    out.reserve(in.size() / 4 * 3);
    unsigned buffer = 0;
    int bits = 0;
    for (char c : in) {
        if (c == '=' || c == '\0') {
            break;
        }
        const char * at = std::strchr(B64, c);
        if (at == nullptr) {
            return false;
        }
        buffer = (buffer << 6) | static_cast<unsigned>(at - B64);
        bits += 6;
        if (bits >= 8) {
            bits -= 8;
            out.push_back(static_cast<char>((buffer >> bits) & 0xff));
        }
    }
    return true;
}

// Appends every "text" field of a tinyasr JSON array, space separated. Only the fields this file writes exist:
// words are objects with "text", "start", "end".
void append_texts(std::string & out, const char * json) {
    if (json == nullptr) {
        return;
    }
    const std::string s(json);
    size_t pos = 0;
    while ((pos = s.find("\"text\":\"", pos)) != std::string::npos) {
        pos += 8;
        std::string word;
        while (pos < s.size() && s[pos] != '"') {
            char c = s[pos++];
            if (c == '\\' && pos < s.size()) {
                c = s[pos++];
                if (c == 'n' || c == 't') {
                    c = ' ';
                } else if (c == 'u' && pos + 4 < s.size()) {
                    const unsigned code = static_cast<unsigned>(std::strtoul(s.substr(pos, 4).c_str(), nullptr, 16));
                    pos += 4;
                    // Enough for the escapes a transcript carries; a surrogate pair is left as its own halves.
                    if (code < 0x80) {
                        c = static_cast<char>(code);
                    } else if (code < 0x800) {
                        word.push_back(static_cast<char>(0xc0 | (code >> 6)));
                        word.push_back(static_cast<char>(0x80 | (code & 0x3f)));
                        continue;
                    } else {
                        word.push_back(static_cast<char>(0xe0 | (code >> 12)));
                        word.push_back(static_cast<char>(0x80 | ((code >> 6) & 0x3f)));
                        word.push_back(static_cast<char>(0x80 | (code & 0x3f)));
                        continue;
                    }
                }
            }
            word.push_back(c);
        }
        pos++; // closing quote
        if (word.empty()) {
            continue;
        }
        if (!out.empty()) {
            out.push_back(' ');
        }
        out += word;
    }
}

std::string transcribe(tinyasr_models * models, const std::string & language, uint32_t beam,
                       const std::string & context, const std::vector<float> & audio, std::string & error) {
    char err[512] = {0};
    tinyasr_file * file = tinyasr_file_new(models, language.c_str(), beam, err, sizeof err);
    if (file == nullptr) {
        error = err;
        return {};
    }
    if (!context.empty()) {
        tinyasr_file_set_context(file, nullptr, nullptr, context.c_str(), 1.5f);
    }
    const size_t step = 1600; // 100 ms
    std::string text;
    for (size_t i = 0; i < audio.size(); i += step) {
        tinyasr_file_push(file, audio.data() + i, std::min(step, audio.size() - i));
        for (const char * p = tinyasr_file_next(file); p != nullptr; p = tinyasr_file_next(file)) {
            append_texts(text, p);
        }
    }
    tinyasr_file_finish(file);
    for (const char * p = tinyasr_file_next(file); p != nullptr; p = tinyasr_file_next(file)) {
        append_texts(text, p);
    }
    tinyasr_file_free(file);
    return text;
}

void reply(const char * status, const std::string & payload) {
    const std::string line = std::string(status) + '\t' + b64_encode(payload) + '\n';
    std::fwrite(line.data(), 1, line.size(), stdout);
    std::fflush(stdout);
}

} // namespace

int main(int argc, char ** argv) {
    if (argc < 3) {
        std::fprintf(stderr, "usage: tinyasr-serve <model.tzf> <silero_vad.onnx> [threads]\n");
        return 2;
    }
    char err[512] = {0};
    tinyasr_models * models = tinyasr_load_file(argv[1], argv[2], err, sizeof err);
    if (models == nullptr) {
        std::fprintf(stderr, "load failed: %s\n", err);
        return 1;
    }
    const int threads = argc > 3 ? std::atoi(argv[3]) : 0;
    tinyasr_set_threads(models, threads > 0 ? static_cast<uint32_t>(threads) : 1);
    std::fprintf(stderr, "loaded %s, threads %d, api %u\n", argv[1], threads, tinyasr_version());
    {   // one empty line tells the parent the engine is ready for requests.
        const char ready[] = "ready\n";
        std::fwrite(ready, 1, sizeof ready - 1, stdout);
        std::fflush(stdout);
    }

    std::string line;
    while (std::getline(std::cin, line)) {
        if (line.empty()) {
            continue;
        }
        const size_t tab1 = line.find('\t');
        const size_t tab2 = tab1 == std::string::npos ? std::string::npos : line.find('\t', tab1 + 1);
        const size_t tab3 = tab2 == std::string::npos ? std::string::npos : line.find('\t', tab2 + 1);
        if (tab1 == std::string::npos || tab2 == std::string::npos || tab3 == std::string::npos) {
            reply("err", "malformed request");
            continue;
        }
        std::string language;
        std::string context;
        std::string audio;
        if (!b64_decode(line.substr(0, tab1), language) ||
            !b64_decode(line.substr(tab2 + 1, tab3 - tab2 - 1), context) ||
            !b64_decode(line.substr(tab3 + 1), audio)) {
            reply("err", "malformed base64");
            continue;
        }
        if (audio.size() % sizeof(float) != 0) {
            reply("err", "audio is not float32");
            continue;
        }
        const uint32_t beam = static_cast<uint32_t>(std::strtoul(line.c_str() + tab1 + 1, nullptr, 10));
        std::vector<float> samples(audio.size() / sizeof(float));
        std::memcpy(samples.data(), audio.data(), audio.size());

        std::string error;
        const std::string text = transcribe(models, language, beam > 0 ? beam : 1, context, samples, error);
        if (!error.empty()) {
            reply("err", error);
        } else {
            reply("ok", text);
        }
    }
    tinyasr_free(models);
    return 0;
}
