package hia.javadoc;

import com.sun.source.doctree.AuthorTree;
import com.sun.source.doctree.DeprecatedTree;
import com.sun.source.doctree.DocCommentTree;
import com.sun.source.doctree.DocTree;
import com.sun.source.doctree.ParamTree;
import com.sun.source.doctree.ReturnTree;
import com.sun.source.doctree.SeeTree;
import com.sun.source.doctree.TextTree;
import com.sun.source.doctree.ThrowsTree;
import com.sun.source.doctree.UnknownBlockTagTree;
import com.sun.source.doctree.VersionTree;
import com.sun.source.tree.CompilationUnitTree;
import com.sun.source.util.DocSourcePositions;
import com.sun.source.util.DocTrees;
import com.sun.source.util.TreePath;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import javax.lang.model.SourceVersion;
import javax.lang.model.element.Element;
import javax.lang.model.element.ElementKind;
import javax.lang.model.element.ExecutableElement;
import javax.lang.model.element.Modifier;
import javax.lang.model.element.Name;
import javax.lang.model.element.PackageElement;
import javax.lang.model.element.TypeElement;
import javax.lang.model.element.VariableElement;
import jdk.javadoc.doclet.Doclet;
import jdk.javadoc.doclet.DocletEnvironment;
import jdk.javadoc.doclet.Reporter;

/**
 * Official JDK Doclet bridge that writes a lightweight JavaDoc extraction
 * artifact for HIA.
 *
 * <p>中文：该 helper 只负责从 JDK 官方 JavaDoc/Doclet 模型读取注释、符号和位置，
 * 不生成 HTML，也不会把源码正文嵌入产物。</p>
 */
public final class HiaJavadocExtractor implements Doclet {
  private Reporter reporter;
  private Path outputPath;
  private Path sourceRoot;

  @Override
  public void init(Locale locale, Reporter reporter) {
    this.reporter = reporter;
  }

  @Override
  public String getName() {
    return "HiaJavadocExtractor";
  }

  @Override
  public Set<? extends Option> getSupportedOptions() {
    Set<Option> options = new LinkedHashSet<>();
    options.add(new StringOption("-hia-output", "<file>", "Write HIA JavaDoc extraction JSON to this file.") {
      @Override
      void accept(String value) {
        outputPath = Paths.get(value).toAbsolutePath().normalize();
      }
    });
    options.add(new StringOption("-hia-source-root", "<dir>", "Root used to relativize Java source paths.") {
      @Override
      void accept(String value) {
        sourceRoot = Paths.get(value).toAbsolutePath().normalize();
      }
    });
    return options;
  }

  @Override
  public SourceVersion getSupportedSourceVersion() {
    return SourceVersion.latest();
  }

  @Override
  public boolean run(DocletEnvironment environment) {
    if (outputPath == null) {
      throw new IllegalStateException("-hia-output is required.");
    }

    if (sourceRoot == null) {
      sourceRoot = Paths.get(".").toAbsolutePath().normalize();
    }

    try {
      sourceRoot = sourceRoot.toRealPath();
      Artifact artifact = collectArtifact(environment);
      writeArtifact(artifact);
      return true;
    } catch (IOException error) {
      throw new IllegalStateException("Unable to write JavaDoc extraction artifact.", error);
    }
  }

  private Artifact collectArtifact(DocletEnvironment environment) {
    Artifact artifact = new Artifact();
    artifact.generatedAt = Instant.now().toString();

    DocTrees docTrees = environment.getDocTrees();
    for (Element element : environment.getIncludedElements()) {
      collectElement(environment, docTrees, artifact, element);
    }

    return artifact;
  }

  private void collectElement(DocletEnvironment environment, DocTrees docTrees, Artifact artifact, Element element) {
    if (!environment.isIncluded(element) || !isApiVisible(element)) {
      return;
    }

    if (isSupportedElement(element)) {
      Symbol symbol = createSymbol(environment, docTrees, element);
      artifact.symbols.put(symbol.id, symbol);
    }

    for (Element enclosedElement : element.getEnclosedElements()) {
      collectElement(environment, docTrees, artifact, enclosedElement);
    }
  }

  /**
   * 公开或受保护成员只有在其外层类型均可公开时才可发布。
   * Public and protected members can be published only through accessible enclosing types.
   */
  private boolean isApiVisible(Element element) {
    // 顶层列表可能直接交付显式指定的类型，因此也检查整个外层链。
    // The top-level list can contain an explicit type, so check the complete enclosing chain.
    for (Element owner = element; owner != null; owner = owner.getEnclosingElement()) {
      ElementKind kind = owner.getKind();
      if (kind == ElementKind.PACKAGE || kind == ElementKind.MODULE) {
        return true;
      }
      // Record component 的可见性由 record 自身决定。A record component inherits its record's visibility.
      if ("RECORD_COMPONENT".equals(kind.name())) {
        continue;
      }
      Set<Modifier> modifiers = owner.getModifiers();
      if (!modifiers.contains(Modifier.PUBLIC) && !modifiers.contains(Modifier.PROTECTED)) {
        return false;
      }
    }
    return true;
  }

  private boolean isSupportedElement(Element element) {
    String kind = element.getKind().name();
    return "MODULE".equals(kind)
        || "PACKAGE".equals(kind)
        || "CLASS".equals(kind)
        || "INTERFACE".equals(kind)
        || "ENUM".equals(kind)
        || "ANNOTATION_TYPE".equals(kind)
        || "RECORD".equals(kind)
        || "CONSTRUCTOR".equals(kind)
        || "METHOD".equals(kind)
        || "FIELD".equals(kind)
        || "ENUM_CONSTANT".equals(kind)
        || "RECORD_COMPONENT".equals(kind);
  }

  private Symbol createSymbol(DocletEnvironment environment, DocTrees docTrees, Element element) {
    Symbol symbol = new Symbol();
    symbol.id = createElementId(element);
    symbol.kind = toSymbolKind(element.getKind());
    symbol.elementKind = element.getKind().name();
    symbol.name = element.getSimpleName().toString();
    symbol.qualifiedName = qualifiedName(element);
    symbol.signature = signature(element);
    // 公共工件收录注释前核对真实源文件。Check the physical source before collecting comments for publication.
    symbol.source = readSource(docTrees, element);
    symbol.comment = readComment(docTrees, element);
    return symbol;
  }

  private String toSymbolKind(ElementKind kind) {
    String name = kind.name();
    if ("MODULE".equals(name)) {
      return "java-module";
    }
    if ("PACKAGE".equals(name)) {
      return "java-package";
    }
    if ("CLASS".equals(name)
        || "INTERFACE".equals(name)
        || "ENUM".equals(name)
        || "ANNOTATION_TYPE".equals(name)
        || "RECORD".equals(name)) {
      return "java-type";
    }
    if ("CONSTRUCTOR".equals(name)) {
      return "java-constructor";
    }
    if ("METHOD".equals(name)) {
      return "java-method";
    }
    if ("FIELD".equals(name)) {
      return "java-field";
    }
    if ("ENUM_CONSTANT".equals(name)) {
      return "java-enum-constant";
    }
    if ("RECORD_COMPONENT".equals(name)) {
      return "java-record-component";
    }
    return "java-member";
  }

  private String createElementId(Element element) {
    return "java:" + qualifiedName(element) + ":" + signature(element);
  }

  private String qualifiedName(Element element) {
    if (element instanceof TypeElement) {
      return ((TypeElement) element).getQualifiedName().toString();
    }
    if (element instanceof PackageElement) {
      return ((PackageElement) element).getQualifiedName().toString();
    }

    Element owner = element.getEnclosingElement();
    if (owner != null && owner != element) {
      return qualifiedName(owner) + "#" + element.getSimpleName();
    }

    return element.getSimpleName().toString();
  }

  private String signature(Element element) {
    if (element instanceof ExecutableElement) {
      ExecutableElement executable = (ExecutableElement) element;
      List<? extends VariableElement> parameters = executable.getParameters();
      List<String> types = new ArrayList<>();
      for (VariableElement parameter : parameters) {
        types.add(parameter.asType().toString());
      }
      return executable.getSimpleName() + "(" + join(types, ", ") + ")";
    }

    if (element instanceof VariableElement) {
      return element.getSimpleName() + ":" + element.asType();
    }

    return element.getSimpleName().toString();
  }

  private Comment readComment(DocTrees docTrees, Element element) {
    DocCommentTree commentTree = docTrees.getDocCommentTree(element);
    if (commentTree == null) {
      return null;
    }

    Comment comment = new Comment();
    comment.kind = "traditional";
    comment.summary = treesToText(commentTree.getFirstSentence());
    comment.body = treesToText(commentTree.getBody());

    for (DocTree blockTag : commentTree.getBlockTags()) {
      comment.tags.add(readTag(blockTag));
    }

    return comment;
  }

  private Tag readTag(DocTree blockTag) {
    Tag tag = new Tag();
    tag.name = tagName(blockTag);
    tag.text = blockTag.toString();

    if (blockTag instanceof ParamTree) {
      ParamTree param = (ParamTree) blockTag;
      tag.subject = param.getName() == null ? null : param.getName().toString();
      tag.text = treesToText(param.getDescription());
    } else if (blockTag instanceof ReturnTree) {
      tag.text = treesToText(((ReturnTree) blockTag).getDescription());
    } else if (blockTag instanceof ThrowsTree) {
      ThrowsTree throwsTree = (ThrowsTree) blockTag;
      tag.subject = throwsTree.getExceptionName().toString();
      tag.text = treesToText(throwsTree.getDescription());
    } else if (blockTag instanceof AuthorTree) {
      tag.text = treesToText(((AuthorTree) blockTag).getName());
    } else if (blockTag instanceof VersionTree) {
      tag.text = treesToText(((VersionTree) blockTag).getBody());
    } else if (blockTag instanceof DeprecatedTree) {
      tag.text = treesToText(((DeprecatedTree) blockTag).getBody());
    } else if (blockTag instanceof SeeTree) {
      tag.text = treesToText(((SeeTree) blockTag).getReference());
    } else if (blockTag instanceof UnknownBlockTagTree) {
      UnknownBlockTagTree unknown = (UnknownBlockTagTree) blockTag;
      tag.name = unknown.getTagName();
      tag.text = treesToText(unknown.getContent());
    }

    return tag;
  }

  private String tagName(DocTree blockTag) {
    String kind = blockTag.getKind().name();
    if ("UNKNOWN_BLOCK_TAG".equals(kind) && blockTag instanceof UnknownBlockTagTree) {
      return ((UnknownBlockTagTree) blockTag).getTagName();
    }

    return kind.toLowerCase(Locale.ROOT).replace("_", "");
  }

  /**
   * 只保留 Doclet 能定位的注释范围。无注释或无行号时仍可保留源文件身份。
   * Retains only comment ranges that the Doclet can locate. File identity can survive without a comment or line number.
   */
  private Source readSource(DocTrees docTrees, Element element) {
    TreePath path = docTrees.getPath(element);
    if (path == null) {
      return null;
    }

    CompilationUnitTree unit = path.getCompilationUnit();
    Source source = new Source();
    source.path = relativize(unit.getSourceFile().toUri());

    DocCommentTree commentTree = docTrees.getDocCommentTree(element);
    if (commentTree != null && unit.getLineMap() != null) {
      // 使用 JDK 注释偏移和行映射。Reuse JDK comment offsets and its line map.
      DocSourcePositions positions = docTrees.getSourcePositions();
      long start = positions.getStartPosition(unit, commentTree, commentTree);
      long end = positions.getEndPosition(unit, commentTree, commentTree);
      if (start >= 0 && end >= start) {
        source.startLine = unit.getLineMap().getLineNumber(start);
        source.startColumn = unit.getLineMap().getColumnNumber(start);
        source.endLine = unit.getLineMap().getLineNumber(end);
        source.endColumn = unit.getLineMap().getColumnNumber(end);
      }
    }

    return source;
  }

  /**
   * 以实际文件系统路径执行第二次边界检查，避免 JDK 发现的文件绕过宿主预检。
   * Validates the physical path again so files discovered by the JDK cannot bypass the host preflight.
   */
  private String relativize(java.net.URI rawUri) {
    if (!"file".equals(rawUri.getScheme())) {
      throw new IllegalStateException("JAVADOC_SOURCE_INVALID: expected a local Java source file.");
    }
    Path file;
    try {
      file = Paths.get(rawUri).toRealPath();
    } catch (IOException | IllegalArgumentException error) {
      throw new IllegalStateException("JAVADOC_SOURCE_INVALID: Java source could not be resolved.");
    }
    if (!file.startsWith(sourceRoot) || file.equals(sourceRoot) || !Files.isRegularFile(file)) {
      throw new IllegalStateException("JAVADOC_SOURCE_OUTSIDE_WORKSPACE: Java source must stay within the authorized workspace.");
    }
    return normalizeSlashes(sourceRoot.relativize(file).toString());
  }

  private void writeArtifact(Artifact artifact) throws IOException {
    Path parent = outputPath.getParent();
    if (parent != null) {
      Files.createDirectories(parent);
    }
    Files.write(outputPath, artifact.toJson().getBytes(StandardCharsets.UTF_8));
  }

  /**
   * 保留纯文本的原始 Unicode，其他节点沿用已有的 Javadoc 文本投影。
   * Preserves original Unicode in plain text and uses the existing projection for other Javadoc nodes.
   */
  private String treesToText(List<? extends DocTree> trees) {
    List<String> values = new ArrayList<>();
    for (DocTree tree : trees) {
      // JDK 的 pretty printer 会将非 ASCII 字符写为转义。The JDK pretty printer escapes non-ASCII text.
      if (tree.getKind() == DocTree.Kind.TEXT && tree instanceof TextTree) {
        values.add(((TextTree) tree).getBody());
      } else {
        values.add(tree.toString());
      }
    }
    return join(values, "").trim();
  }

  private static String normalizeSlashes(String value) {
    return value.replace('\\', '/');
  }

  private static String join(List<String> values, String delimiter) {
    StringBuilder builder = new StringBuilder();
    for (int index = 0; index < values.size(); index += 1) {
      if (index > 0) {
        builder.append(delimiter);
      }
      builder.append(values.get(index));
    }
    return builder.toString();
  }

  private static String jsonString(String value) {
    if (value == null) {
      return "null";
    }

    StringBuilder builder = new StringBuilder();
    builder.append('"');
    for (int index = 0; index < value.length(); index += 1) {
      char character = value.charAt(index);
      switch (character) {
        case '"':
          builder.append("\\\"");
          break;
        case '\\':
          builder.append("\\\\");
          break;
        case '\b':
          builder.append("\\b");
          break;
        case '\f':
          builder.append("\\f");
          break;
        case '\n':
          builder.append("\\n");
          break;
        case '\r':
          builder.append("\\r");
          break;
        case '\t':
          builder.append("\\t");
          break;
        default:
          if (character < 0x20) {
            builder.append(String.format("\\u%04x", (int) character));
          } else {
            builder.append(character);
          }
      }
    }
    builder.append('"');
    return builder.toString();
  }

  private abstract static class StringOption implements Option {
    private final String name;
    private final String parameters;
    private final String description;

    StringOption(String name, String parameters, String description) {
      this.name = name;
      this.parameters = parameters;
      this.description = description;
    }

    @Override
    public int getArgumentCount() {
      return 1;
    }

    @Override
    public String getDescription() {
      return description;
    }

    @Override
    public Kind getKind() {
      return Kind.OTHER;
    }

    @Override
    public List<String> getNames() {
      return Collections.singletonList(name);
    }

    @Override
    public String getParameters() {
      return parameters;
    }

    @Override
    public boolean process(String option, List<String> arguments) {
      accept(arguments.get(0));
      return true;
    }

    abstract void accept(String value);
  }

  private static final class Artifact {
    String generatedAt;
    final Map<String, Symbol> symbols = new LinkedHashMap<>();

    String toJson() {
      StringBuilder builder = new StringBuilder();
      builder.append("{");
      builder.append("\"contract\":\"javadoc-extraction\",");
      builder.append("\"version\":\"0.1.0-draft\",");
      builder.append("\"generator\":{\"name\":\"@hia-doc/java-doc-extractor\",\"version\":\"0.1.0\"},");
      builder.append("\"sourceTool\":{\"name\":\"javadoc\",\"api\":\"jdk.javadoc.doclet.Doclet\"},");
      builder.append("\"generatedAt\":").append(jsonString(generatedAt)).append(",");
      builder.append("\"sourcesContentPolicy\":\"none\",");
      builder.append("\"symbols\":[");
      int index = 0;
      for (Symbol symbol : symbols.values()) {
        if (index > 0) {
          builder.append(",");
        }
        builder.append(symbol.toJson());
        index += 1;
      }
      builder.append("],");
      builder.append("\"diagnostics\":[]");
      builder.append("}");
      return builder.toString();
    }
  }

  private static final class Symbol {
    String id;
    String kind;
    String elementKind;
    String name;
    String qualifiedName;
    String signature;
    Comment comment;
    Source source;

    String toJson() {
      StringBuilder builder = new StringBuilder();
      builder.append("{");
      builder.append("\"id\":").append(jsonString(id)).append(",");
      builder.append("\"kind\":").append(jsonString(kind)).append(",");
      builder.append("\"elementKind\":").append(jsonString(elementKind)).append(",");
      builder.append("\"name\":").append(jsonString(name)).append(",");
      builder.append("\"qualifiedName\":").append(jsonString(qualifiedName)).append(",");
      builder.append("\"signature\":").append(jsonString(signature)).append(",");
      builder.append("\"comment\":").append(comment == null ? "null" : comment.toJson()).append(",");
      builder.append("\"source\":").append(source == null ? "null" : source.toJson());
      builder.append("}");
      return builder.toString();
    }
  }

  private static final class Comment {
    String kind;
    String summary;
    String body;
    final List<Tag> tags = new ArrayList<>();

    String toJson() {
      StringBuilder builder = new StringBuilder();
      builder.append("{");
      builder.append("\"kind\":").append(jsonString(kind)).append(",");
      builder.append("\"summary\":").append(jsonString(summary)).append(",");
      builder.append("\"body\":").append(jsonString(body)).append(",");
      builder.append("\"tags\":[");
      for (int index = 0; index < tags.size(); index += 1) {
        if (index > 0) {
          builder.append(",");
        }
        builder.append(tags.get(index).toJson());
      }
      builder.append("]");
      builder.append("}");
      return builder.toString();
    }
  }

  private static final class Tag {
    String name;
    String subject;
    String text;

    String toJson() {
      StringBuilder builder = new StringBuilder();
      builder.append("{");
      builder.append("\"name\":").append(jsonString(name)).append(",");
      builder.append("\"subject\":").append(jsonString(subject)).append(",");
      builder.append("\"text\":").append(jsonString(text));
      builder.append("}");
      return builder.toString();
    }
  }

  private static final class Source {
    String path;
    long startLine;
    long startColumn;
    long endLine;
    long endColumn;

    /**
     * 仅在 JDK 提供完整的正向一基范围时输出坐标。
     * Emits coordinates only for a complete, ordered, one-based JDK range.
     */
    String toJson() {
      StringBuilder builder = new StringBuilder();
      builder.append("{");
      builder.append("\"path\":").append(jsonString(path));
      // 默认零值仅表示缺失。Default zeros represent missing evidence.
      if (startLine > 0 && startColumn > 0 && endLine > 0 && endColumn > 0
          && (startLine < endLine || (startLine == endLine && startColumn <= endColumn))) {
        builder.append(",\"range\":{\"start\":{\"line\":").append(startLine).append(",\"column\":").append(startColumn)
            .append("},\"end\":{\"line\":").append(endLine).append(",\"column\":").append(endColumn).append("}},");
        builder.append("\"rangeSource\":\"javadoc-doclet-tree\"");
      }
      builder.append("}");
      return builder.toString();
    }
  }
}
