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
