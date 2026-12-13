# @hia-doc/java-doc-extractor

Extracts Java declarations and Javadoc comments through the official JDK Doclet API.

The extractor includes public and protected declarations in accessible types. Both
package selection and explicit Java files use this scope. Source roots and files
must resolve within the authorized `workspaceRoot`, including after symlink
resolution. Outside sources are rejected before artifacts are written.

Source locations include a workspace-relative file path where available. A range
is emitted only when the Doclet supplies valid one-based comment coordinates.

中文说明：抽取范围为可访问类型中的 public 和 protected 声明。源码以授权工作区为界，
不允许通过符号链接或目录联接跳出。产物保留相对文件路径，仅在 Doclet 提供有效注释
行列时写入范围。

The extractor binds `{@link}`, `{@linkplain}`, and program-element `@see`
references only to declarations present in the public artifact. A reference to
an overloaded callable needs an explicit parameter list. Unknown, ambiguous,
and out-of-scope targets retain the comment text and produce diagnostics.

A method's explicit `{@inheritDoc}` in its first sentence is expanded only
when the extractor proves a unique public overridden summary. The record keeps
the immediate donor's symbol ID. An ambiguous or unavailable donor leaves the
local marker and produces a diagnostic. The JDK rejects cyclic type inheritance
before a new extraction artifact can be written.

中文说明：只连接当前公开工件中的原生引用目标。重载目标需要明确的参数列表。
方法首句的显式继承要求唯一、公开的摘要来源，结果保存直接供体的符号 ID。
无法证明时保留注释原文，附带诊断。
