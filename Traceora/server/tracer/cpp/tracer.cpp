
#include <iostream>
#include <string>
#include <sstream>
#include <vector>
#include <map>
#include <regex>
#include <cstdlib>

using namespace std;

map<string, string> variables;
vector<string> events;
string output;

string escapeJson(const string& value) {
    string result;

    for (char c : value) {
        switch (c) {
            case '"': result += "\\\""; break;
            case '\\': result += "\\\\"; break;
            case '\n': result += "\\n"; break;
            case '\r': result += "\\r"; break;
            case '\t': result += "\\t"; break;
            default: result += c;
        }
    }

    return result;
}

string evaluate(string expression) {
    expression = regex_replace(
        expression,
        regex("^\\s+|\\s+$"),
        ""
    );

    if (variables.count(expression)) {
        return variables[expression];
    }

    if (expression.size() >= 2 &&
        expression.front() == '"' &&
        expression.back() == '"') {
        return expression.substr(1, expression.size() - 2);
    }

    try {
        size_t pos;
        double value = stod(expression, &pos);

        if (pos == expression.size()) {
            ostringstream result;
            result << value;
            return result.str();
        }
    } catch (...) {}

    return expression;
}

void addEvent(int step, int line, const string& source) {
    ostringstream event;

    event << "{";
    event << "\"step\":" << step << ",";
    event << "\"type\":\"line\",";
    event << "\"line\":" << line << ",";
    event << "\"function\":\"main\",";
    event << "\"source\":\"" << escapeJson(source) << "\",";
    event << "\"variables\":{";

    int count = 0;

    for (const auto& entry : variables) {
        if (count++) event << ",";

        event << "\"" << escapeJson(entry.first) << "\":";
        event << "\"" << escapeJson(entry.second) << "\"";
    }

    event << "}}";

    events.push_back(event.str());
}

int main() {
    string json;
    string inputLine;

    while (getline(cin, inputLine)) {
        json += inputLine;
    }

    regex codePattern(
        "\"code\"\\s*:\\s*\"((?:\\\\.|[^\"\\\\])*)\""
    );

    smatch match;

    if (!regex_search(json, match, codePattern)) {
        cout << "{\"status\":\"error\",\"events\":[],"
             << "\"error\":{\"type\":\"InputError\","
             << "\"message\":\"Code is required\"}}";
        return 0;
    }

    string code = match[1].str();

    // Decode basic JSON escape sequences.
    string decoded;

    for (size_t i = 0; i < code.size(); i++) {
        if (code[i] == '\\' && i + 1 < code.size()) {
            char next = code[++i];

            if (next == 'n') decoded += '\n';
            else if (next == 't') decoded += '\t';
            else if (next == 'r') decoded += '\r';
            else decoded += next;
        } else {
            decoded += code[i];
        }
    }

    istringstream codeStream(decoded);
    string line;

    int lineNumber = 0;

    regex declaration(
        R"((int|double|float|long|string|bool)\s+(\w+)\s*=\s*(.+);)"
    );

    regex printStatement(
        R"(cout\s*<<\s*(.+?)\s*;)"
    );

    while (getline(codeStream, line)) {
        lineNumber++;

        string source = regex_replace(
            line,
            regex("^\\s+|\\s+$"),
            ""
        );

        if (source.empty() ||
            source == "{" ||
            source == "}" ||
            source.find("#include") == 0 ||
            source.find("using namespace") == 0 ||
            source.find("int main") == 0) {
            continue;
        }

        smatch declarationMatch;

        // Capture the state before executing the statement.
        addEvent(events.size() + 1, lineNumber, source);

        if (regex_search(source, declarationMatch, declaration)) {
            string name = declarationMatch[2];
            string expression = declarationMatch[3];

            variables[name] = evaluate(expression);
            continue;
        }

        smatch printMatch;

        if (regex_search(source, printMatch, printStatement)) {
            string expression = printMatch[1];

            output += evaluate(expression);
            output += "\n";
        }
    }

    cout << "{";
    cout << "\"status\":\"success\",";
    cout << "\"events\":[";

    for (size_t i = 0; i < events.size(); i++) {
        if (i) cout << ",";
        cout << events[i];
    }

    cout << "],";
    cout << "\"eventCount\":" << events.size() << ",";
    cout << "\"truncated\":false,";
    cout << "\"output\":\"" << escapeJson(output) << "\",";
    cout << "\"errorOutput\":\"\",";
    cout << "\"outputTruncated\":false,";
    cout << "\"error\":null";
    cout << "}";

    return 0;
}
