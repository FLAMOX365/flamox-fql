# FQL language reference

This page describes FQL version 1.

A document starts with `FQL 1;`. The statements below may follow in any order, and each one ends with `;`. Keywords are case-insensitive. The formatter prints statements in this order: sources, joins, filter, dimensions, measures, sorting, visualization.

## Grammar

```ebnf
document      = "FQL" , "1" , ";" , { statement } ;
statement     = source | join | filter | dimension | measure | sort | visualization ;
source        = "SOURCE" , identifier , "AS" , alias , [ "NAME" , string ] , ";" ;
join          = "JOIN" , ( "INNER" | "LEFT" ) , reference , "=" , reference , ";" ;
filter        = "FILTER" , predicate , ";" ;
predicate     = reference , comparison , scalar
              | reference , "IS" , [ "NOT" ] , "NULL"
              | ( "AND" | "OR" ) , "(" , predicate , { "," , predicate } , ")" ;
comparison    = "=" | "!=" | ">" | ">=" | "<" | "<=" | "CONTAINS" ;
dimension     = "DIMENSION" , ( reference | bucket , "(" , reference , ")" ) ,
                "AS" , alias , [ "NAME" , string ] , ";" ;
bucket        = "DAY" | "MONTH" | "YEAR" ;
measure       = "MEASURE" , ( "COUNT" , "(" , alias , ")"
              | ( "SUM" | "AVG" | "MIN" | "MAX" ) , "(" , reference , ")" ) ,
                "AS" , alias , [ "NAME" , string ] , ";" ;
sort          = "SORT" , alias , ( "ASC" | "DESC" ) , ";" ;
visualization = "VISUALIZE" , ( "TABLE" | "BAR" | "LINE" | "AREA" | "PIE" | "DONUT" |
                "POLAR_AREA" | "RADIAL_BAR" | "RADAR" | "TREEMAP" | "SCATTER" | "HEATMAP" | "KPI" ) ,
                [ "CATEGORY" , alias ] , [ "VALUE" , alias ] , [ "SERIES" , alias ] , ";" ;
reference     = alias , "." , identifier ;
scalar        = string | finiteNumber | "TRUE" | "FALSE" ;
```

- **Identifiers** are plain (`A`–`Z`, `a`–`z`, `_`, then also digits) or quoted with backticks. Two backticks inside a quoted identifier stand for one. JSON-style backslash escapes allow control characters and Unicode. Keywords may appear unquoted where only an identifier fits; the formatter quotes them.
- **Strings** use double quotes and JSON escapes.
- **Comments** start with `--` for one line or use `/* … */` for a block.
- **Names** given with `NAME` are optional display names. They never replace a technical key.

`AND(…)` and `OR(…)` keep the exact tree of nested filter groups, even with one child. There is no implicit operator precedence. `COUNT(alias)` stands for the distinct records of that source; the language itself calculates nothing.

## Limits

| Item                       | Limit                                                            |
| -------------------------- | ---------------------------------------------------------------- |
| Source text                | 32 KiB and 4096 tokens                                           |
| Sources                    | 1–4, each with a unique alias                                    |
| Joins                      | exactly one connected join for each additional source            |
| Dimensions                 | at most 2                                                        |
| Measures                   | 1–4                                                              |
| Sort statements            | at most 3                                                        |
| Filter statements          | at most 1, with 1–20 children per group and a nesting depth of 3 |
| Visualization statements   | exactly 1                                                        |
| Aliases                    | `[a-z][a-z0-9_]{0,31}`                                           |
| Data source and field keys | at most 64 characters                                            |
| Display names              | at most 80 characters                                            |

- Null checks take no value. Every other comparison needs one, and `CONTAINS` needs text. Numbers must be finite.
- Sort, chart and field references must point to declared aliases.
- `PIE`, `DONUT`, `POLAR_AREA` and `RADIAL_BAR` need exactly one dimension and no `SERIES`. `RADIAL_BAR` also needs `COUNT`.
- `HEATMAP` needs two different dimensions for `CATEGORY` and `SERIES`.

## Document

`FqlLanguage.parse(text)` returns a `QUERY` document with the fields `sources`, `joins`, optional `filter`, `dimensions`, `measures`, `sort` and `visualization`. It returns a document only when the whole text is valid. Otherwise it returns diagnostics with one of these codes:

| Code           | Meaning                                                   |
| -------------- | --------------------------------------------------------- |
| `FQL_LIMIT`    | The text or its number of tokens is too large.            |
| `FQL_LEX`      | The text contains an invalid character, string or number. |
| `FQL_SYNTAX`   | A statement does not match the grammar.                   |
| `FQL_VERSION`  | The document uses an unknown language version.            |
| `FQL_SEMANTIC` | The statements are complete but contradict each other.    |

After a syntax error, the parser continues behind the next semicolon, so one run can report several independent errors.

## What FQL does not do

FQL knows neither your data sources nor your users. Field types, allowed joins, currencies and permissions belong to the application that executes a query. Check every parsed document against your own catalog, and never pass FQL text to a database.
