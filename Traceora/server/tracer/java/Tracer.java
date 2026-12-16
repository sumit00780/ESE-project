package Traceora.server.tracer.java;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class Tracer {

    static class Event {
        int step;
        int line;
        String source;
        Map<String, Object> variables;

        Event(int step, int line, String source,
              Map<String, Object> variables) {
            this.step = step;
            this.line = line;
            this.source = source;
            this.variables = new LinkedHashMap<>(variables);
        }
    }

    public static void main(String[] args) {
        try {
            BufferedReader reader = new BufferedReader(
                new InputStreamReader(System.in)
            );

            StringBuilder jsonInput = new StringBuilder();
            String line;

            while ((line = reader.readLine()) != null) {
                jsonInput.append(line);
            }

            String code = extractJsonString(
                jsonInput.toString(), "code"
            );

            if (code == null || code.trim().isEmpty()) {
                System.out.println("{\"status\":\"error\",\"events\":[],\"error\":{\"type\":\"InputError\",\"message\":\"Code is required\"}}");
                return;
            }

            trace(code);

        } catch (Exception e) {
            System.out.println("{\"status\":\"error\",\"events\":[],\"error\":{\"type\":\"TracerError\",\"message\":\"Tracer failed\"}}");
        }
    }

    static void trace(String code) {
        String[] lines = code.split("\\n", -1);

        Map<String, Object> variables = new LinkedHashMap<>();
        List<Event> events = new ArrayList<>();

        StringBuilder output = new StringBuilder();

        Pattern declaration = Pattern.compile(
            "(int|double|float|long|boolean|String)\\s+(\\w+)\\s*=\\s*(.+);"
        );

        Pattern print = Pattern.compile(
            "System\\.out\\.println\\((.*)\\);"
        );

        for (int i = 0; i < lines.length; i++) {
            String source = lines[i].trim();

            if (source.isEmpty()
                || source.startsWith("package ")
                || source.startsWith("import ")
                || source.equals("{")
                || source.equals("}")
                || source.startsWith("public class ")
                || source.startsWith("class ")
                || source.startsWith("public static void main")) {
                continue;
            }

            events.add(new Event(
                events.size() + 1,
                i + 1,
                source,
                variables
            ));

            Matcher declarationMatcher =
                declaration.matcher(source);

            if (declarationMatcher.matches()) {
                String type = declarationMatcher.group(1);
                String name = declarationMatcher.group(2);
                String expression = declarationMatcher.group(3);

                Object value = evaluate(expression, variables, type);

                variables.put(name, value);
                continue;
            }

            Matcher printMatcher = print.matcher(source);

            if (printMatcher.matches()) {
                String expression = printMatcher.group(1).trim();

                Object value = evaluate(
                    expression, variables, "String"
                );

                output.append(value == null ? "null" : value);
                output.append("\n");
            }
        }

        System.out.println(toJson(events, variables, output));
    }

    static Object evaluate(
        String expression,
        Map<String, Object> variables,
        String type
    ) {
        expression = expression.trim();

        if (variables.containsKey(expression)) {
            return variables.get(expression);
        }

        if (expression.startsWith("\"")
            && expression.endsWith("\"")) {
            return expression.substring(1, expression.length() - 1);
        }

        if (expression.equals("true")) return true;
        if (expression.equals("false")) return false;

        try {
            if (expression.contains("+")) {
                String[] parts = expression.split("\\+");

                double total = 0;

                for (String part : parts) {
                    Object value = evaluate(
                        part, variables, "double"
                    );

                    total += Double.parseDouble(value.toString());
                }

                if (type.equals("int")) return (int) total;
                return total;
            }

            if (type.equals("int")) {
                return Integer.parseInt(expression);
            }

            if (type.equals("long")) {
                return Long.parseLong(expression);
            }

            if (type.equals("float")) {
                return Float.parseFloat(expression);
            }

            if (type.equals("double")) {
                return Double.parseDouble(expression);
            }

        } catch (Exception ignored) {
            return expression;
        }

        return expression;
    }

    static String extractJsonString(String json, String key) {
        Pattern pattern = Pattern.compile(
            "\"" + Pattern.quote(key) + "\"\\s*:\\s*\"((?:\\\\.|[^\"\\\\])*)\""
        );

        Matcher matcher = pattern.matcher(json);

        if (!matcher.find()) return null;

        return matcher.group(1)
            .replace("\\n", "\n")
            .replace("\\t", "\t")
            .replace("\\\"", "\"")
            .replace("\\\\", "\\");
    }

    static String escape(String value) {
        return value
            .replace("\\", "\\\\")
            .replace("\"", "\\\"")
            .replace("\n", "\\n")
            .replace("\r", "\\r")
            .replace("\t", "\\t");
    }

    static String toJson(
        List<Event> events,
        Map<String, Object> variables,
        StringBuilder output
    ) {
        StringBuilder json = new StringBuilder();

        json.append("{\"status\":\"success\",\"events\":[");

        for (int i = 0; i < events.size(); i++) {
            Event event = events.get(i);

            if (i > 0) json.append(",");

            json.append("{");
            json.append("\"step\":").append(event.step).append(",");
            json.append("\"type\":\"line\",");
            json.append("\"line\":").append(event.line).append(",");
            json.append("\"function\":\"main\",");
            json.append("\"source\":\"")
                .append(escape(event.source)).append("\",");
            json.append("\"variables\":{");

            int count = 0;

            for (Map.Entry<String, Object> entry
                : event.variables.entrySet()) {

                if (count++ > 0) json.append(",");

                json.append("\"")
                    .append(escape(entry.getKey()))
                    .append("\":");

                json.append(valueToJson(entry.getValue()));
            }

            json.append("}}");
        }

        json.append("],");
        json.append("\"eventCount\":").append(events.size()).append(",");
        json.append("\"truncated\":false,");
        json.append("\"output\":\"")
            .append(escape(output.toString())).append("\",");
        json.append("\"errorOutput\":\"\",");
        json.append("\"outputTruncated\":false,");
        json.append("\"error\":null}");

        return json.toString();
    }

    static String valueToJson(Object value) {
        if (value == null) return "null";

        if (value instanceof Number || value instanceof Boolean) {
            return value.toString();
        }

        return "\"" + escape(value.toString()) + "\"";
    }
}
