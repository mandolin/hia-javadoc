package hia.javadoc;

import com.sun.source.doctree.AuthorTree;
import com.sun.source.doctree.DeprecatedTree;
import com.sun.source.doctree.DocCommentTree;
import com.sun.source.doctree.DocTree;
import com.sun.source.doctree.ErroneousTree;
import com.sun.source.doctree.InheritDocTree;
import com.sun.source.doctree.LinkTree;
import com.sun.source.doctree.ReferenceTree;
import com.sun.source.doctree.ParamTree;
import com.sun.source.doctree.ReturnTree;
import com.sun.source.doctree.SeeTree;
import com.sun.source.doctree.TextTree;
import com.sun.source.doctree.ThrowsTree;
import com.sun.source.doctree.UnknownBlockTagTree;
import com.sun.source.doctree.VersionTree;
import com.sun.source.tree.CompilationUnitTree;
import com.sun.source.util.DocSourcePositions;
import com.sun.source.util.DocTreePath;
import com.sun.source.util.DocTreePathScanner;
import com.sun.source.util.DocTreeScanner;
import com.sun.source.util.DocTrees;
import com.sun.source.util.TreePath;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import javax.lang.model.SourceVersion;
import javax.lang.model.element.Element;
import javax.lang.model.element.ElementKind;
import javax.lang.model.element.ExecutableElement;
import javax.lang.model.element.Modifier;
import javax.lang.model.element.ModuleElement;
import javax.lang.model.element.Name;
import javax.lang.model.element.PackageElement;
import javax.lang.model.element.TypeElement;
import javax.lang.model.element.TypeParameterElement;
import javax.lang.model.element.VariableElement;
import javax.lang.model.type.TypeMirror;
import javax.lang.model.type.TypeKind;
import javax.lang.model.util.Elements;
import javax.lang.model.util.Types;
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
    Map<Element, Symbol> published = new LinkedHashMap<>();
    for (Element element : environment.getIncludedElements()) {
      collectElement(environment, docTrees, artifact, published, element);
    }

    // 等公开集合完整后才连接引用及摘要。Resolve links and summaries only after the public set is complete.
    for (Map.Entry<Element, Symbol> entry : published.entrySet()) {
      entry.getValue().reading = DeclarationReading.of(entry.getKey(), published, environment.getTypeUtils());
    }
    new DocumentationSemantics(environment, published, artifact).apply();
    return artifact;
  }

  private void collectElement(DocletEnvironment environment, DocTrees docTrees, Artifact artifact,
      Map<Element, Symbol> published, Element element) {
    if (published.containsKey(element) || !environment.isIncluded(element) || !isApiVisible(element)) {
      return;
    }

    if (isSupportedElement(element)) {
      Symbol symbol = createSymbol(docTrees, element);
      // 同一工件的旧 ID 冲突须失败，避免同名模块替换已公开条目。
      // Fail on conflicting legacy IDs rather than replacing an entry with a same-named module.
      if (artifact.symbols.putIfAbsent(symbol.id, symbol) != null) {
        throw new IllegalStateException("JAVADOC_LEGACY_SYMBOL_ID_COLLISION: " + symbol.id);
      }
      published.put(element, symbol);
    }

    for (Element enclosedElement : element.getEnclosedElements()) {
      collectElement(environment, docTrees, artifact, published, enclosedElement);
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

  private Symbol createSymbol(DocTrees docTrees, Element element) {
    Symbol symbol = new Symbol();
    symbol.id = createElementId(element);
    symbol.kind = toSymbolKind(element.getKind());
    symbol.elementKind = element.getKind().name();
    symbol.name = element.getSimpleName().toString();
    symbol.qualifiedName = element instanceof ModuleElement
        ? ((ModuleElement) element).getQualifiedName().toString() : qualifiedName(element);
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

  /** 保留标准块标签正文及引用标签中的分隔。 Retains standard block-tag text and its reference-label separation. */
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
      List<? extends DocTree> reference = ((SeeTree) blockTag).getReference();
      // 程序符号和作者标签是两个原生子节点。The program symbol and author label are separate native children.
      if (!reference.isEmpty() && reference.get(0) instanceof ReferenceTree) {
        tag.text = joinReference((ReferenceTree) reference.get(0), reference.subList(1, reference.size()));
      } else {
        tag.text = treesToText(reference);
      }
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
  private static String treesToText(List<? extends DocTree> trees) {
    List<String> values = new ArrayList<>();
    for (DocTree tree : trees) {
      values.add(docTreeText(tree));
    }
    return join(values, "").trim();
  }

  /** 直接读取原生文本避免 Unicode 字符转义。 Reads native text directly to preserve Unicode. */
  private static String docTreeText(DocTree tree) {
    if (tree instanceof TextTree && (tree.getKind() == DocTree.Kind.TEXT || tree.getKind() == DocTree.Kind.ERRONEOUS)) {
      return ((TextTree) tree).getBody();
    }
    if (tree instanceof LinkTree) {
      LinkTree link = (LinkTree) tree;
      String tag = tree.getKind() == DocTree.Kind.LINK_PLAIN ? "linkplain" : "link";
      return "{@" + tag + " " + joinReference(link.getReference(), link.getLabel()) + "}";
    }
    return tree.toString();
  }

  /** 组合原生程序引用及其 Unicode 标签。 Joins a native program reference with its Unicode label. */
  private static String joinReference(ReferenceTree reference, List<? extends DocTree> labels) {
    String label = treesToText(labels);
    String signature = reference == null ? "" : reference.getSignature();
    return label.isEmpty() ? signature : signature + " " + label;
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

  /**
   * 使用编译器语义核对当前公开工件内的文档引用和显式摘要供体。
   * Verifies documentation references and explicit summary donors against the compiler model and the current public artifact.
   */
  private static final class DocumentationSemantics {
    private final DocTrees trees;
    private final Elements elements;
    private final Types types;
    // 绑定以编译器元素为键，显示名和签名文本不作为连接依据。
    // Bindings use compiler elements as keys. Display names and signature strings are not used as join keys.
    private final Map<Element, Symbol> published;
    private final Artifact artifact;

    DocumentationSemantics(DocletEnvironment environment, Map<Element, Symbol> published, Artifact artifact) {
      trees = environment.getDocTrees();
      elements = environment.getElementUtils();
      types = environment.getTypeUtils();
      this.published = published;
      this.artifact = artifact;
    }

    /**
     * 在收集全部公开声明后应用语义结果，诊断只指向当前工件中的符号。
     * Applies semantics after collection so diagnostics and targets refer only to the current artifact.
     */
    void apply() {
      Map<String, Integer> symbolIndexes = new LinkedHashMap<>();
      for (String id : artifact.symbols.keySet()) {
        symbolIndexes.put(id, symbolIndexes.size());
      }

      for (Map.Entry<Element, Symbol> entry : published.entrySet()) {
        Element declaration = entry.getKey();
        Symbol symbol = publicSymbol(declaration);
        if (symbol == null || symbol.comment == null) {
          continue;
        }

        DocCommentTree comment = trees.getDocCommentTree(declaration);
        String targetPath = "symbols." + symbolIndexes.get(symbol.id);
        Map<String, String> problems = new LinkedHashMap<>();
        if (declaration.getKind() == ElementKind.METHOD && hasDirectSummaryMarker(comment)) {
          Summary summary = resolveSummary((ExecutableElement) declaration, new LinkedHashSet<>());
          if (summary.problem != null) {
            problems.put(summary.problem, summary.message);
          } else {
            symbol.comment.summary = summary.text;
            symbol.comment.summaryInheritedFrom = summary.donorId;
          }
        }

        TreePath sourcePath = trees.getPath(declaration);
        if (sourcePath != null) {
          new CommentScanner(declaration, comment, symbol, targetPath, problems).scan(new DocTreePath(sourcePath, comment), null);
        }
        for (Map.Entry<String, String> problem : problems.entrySet()) {
          artifact.diagnostics.add(new Diagnostic(problem.getKey(), problem.getValue(), targetPath));
        }
      }
    }

    /** 仅返回实际写入的声明。 Returns only a declaration actually serialized in this artifact. */
    private Symbol publicSymbol(Element declaration) {
      Symbol symbol = published.get(declaration);
      return symbol != null && artifact.symbols.get(symbol.id) == symbol ? symbol : null;
    }

    /**
     * 在泛型父类型和接口中寻找每条路径最近的有摘要重写。
     * Finds the nearest documented override on each generic superclass or interface path.
     */
    private Summary resolveSummary(ExecutableElement method, Set<ExecutableElement> active) {
      DocCommentTree comment = trees.getDocCommentTree(method);
      if (comment == null || comment.getFirstSentence().isEmpty()) {
        return Summary.problem("JAVADOC_INHERIT_UNRESOLVED", "No usable overridden method summary was available.");
      }
      List<? extends DocTree> sentence = comment.getFirstSentence();
      if (active.contains(method)) {
        return Summary.problem("JAVADOC_INHERIT_CYCLE", "The explicit documentation inheritance chain is cyclic.");
      }
      if (active.size() >= 64) {
        return Summary.problem("JAVADOC_INHERIT_UNRESOLVED", "The explicit summary inheritance chain exceeds the supported depth.");
      }

      // 只替换首句中的直接标记，嵌套或编造的标记不可作为供体。
      // Replace only direct first-sentence markers. Nested or literal markers cannot establish a donor.
      for (DocTree tree : sentence) {
        if (tree.getKind() != DocTree.Kind.INHERIT_DOC && containsInheritMarker(Collections.singletonList(tree))) {
          return Summary.problem("JAVADOC_INHERIT_UNSUPPORTED_CONTEXT", "An inherited summary contains a marker outside the supported first-sentence position.");
        }
      }
      if (!hasDirectSummaryMarker(comment)) {
        return new Summary(treesToText(sentence), null, null, null);
      }

      TypeElement owner = (TypeElement) method.getEnclosingElement();
      Deque<TypeMirror> pending = new ArrayDeque<>(types.directSupertypes(owner.asType()));
      Set<TypeElement> visited = new LinkedHashSet<>();
      Set<ExecutableElement> donors = new LinkedHashSet<>();
      boolean hasUnpublishedOverride = false;
      while (!pending.isEmpty()) {
        TypeMirror parent = pending.removeFirst();
        Element parentType = types.asElement(parent);
        if (!(parentType instanceof TypeElement) || !visited.add((TypeElement) parentType)) {
          continue;
        }

        // 在这个分支遇到有摘要的重写即停止，缺少摘要时继续找祖先。
        // Stop this branch at a documented override and continue to ancestors when its summary is absent.
        boolean branchHasDonor = false;
        for (Element member : parentType.getEnclosedElements()) {
          if (member.getKind() != ElementKind.METHOD
              || !elements.overrides(method, (ExecutableElement) member, owner)) {
            continue;
          }
          if (publicSymbol(member) == null) {
            hasUnpublishedOverride = true;
            branchHasDonor = true;
            continue;
          }
          DocCommentTree parentComment = trees.getDocCommentTree(member);
          if (parentComment != null && !parentComment.getFirstSentence().isEmpty()) {
            donors.add((ExecutableElement) member);
            branchHasDonor = true;
          }
        }
        if (!branchHasDonor) {
          pending.addAll(types.directSupertypes(parent));
        }
      }

      if (donors.size() > 1) {
        return Summary.problem("JAVADOC_INHERIT_AMBIGUOUS", "More than one independent overridden method supplies a summary.");
      }
      if (hasUnpublishedOverride) {
        return Summary.problem("JAVADOC_INHERIT_DONOR_OUTSIDE_PUBLIC_ARTIFACT", "An overridden method is outside the current public artifact.");
      }
      if (donors.isEmpty()) {
        return Summary.problem("JAVADOC_INHERIT_UNRESOLVED", "No usable overridden method summary was available.");
      }

      // 去重后的唯一直接来源也必须能证明其自身显式继承。
      // The single deduplicated immediate donor must resolve any explicit inheritance of its own.
      ExecutableElement donor = donors.iterator().next();
      active.add(method);
      Summary inherited = resolveSummary(donor, active);
      active.remove(method);
      if (inherited.problem != null) {
        return inherited;
      }
      if (inherited.text.isEmpty()) {
        return Summary.problem("JAVADOC_INHERIT_UNRESOLVED", "The unique overridden method has no usable summary text.");
      }
      StringBuilder resolved = new StringBuilder();
      for (DocTree tree : sentence) {
        resolved.append(tree.getKind() == DocTree.Kind.INHERIT_DOC ? inherited.text : docTreeText(tree));
      }
      return new Summary(resolved.toString().trim(), publicSymbol(donor).id, null, null);
    }

    /** 界定可直接替换的首句标记。 Identifies first-sentence markers eligible for substitution. */
    private static boolean hasDirectSummaryMarker(DocCommentTree comment) {
      return comment.getFirstSentence().stream().anyMatch(tree -> tree.getKind() == DocTree.Kind.INHERIT_DOC);
    }

    /** 区分真实嵌套标签和作者写入的字面文字。 Distinguishes an actual nested tag from literal author text. */
    private static boolean containsInheritMarker(List<? extends DocTree> trees) {
      DocTreeScanner<Boolean, Void> scanner = new DocTreeScanner<Boolean, Void>() {
        @Override public Boolean visitInheritDoc(InheritDocTree tree, Void unused) {
          return true;
        }

        @Override public Boolean reduce(Boolean left, Boolean right) {
          return Boolean.TRUE.equals(left) || Boolean.TRUE.equals(right);
        }
      };
      return Boolean.TRUE.equals(scanner.scan(trees, null));
    }

    /**
     * 只对标准文档树中的程序引用建立边，互相引用不触发递归。
     * Builds edges only for program references in standard documentation trees. Mutual references are never expanded.
     */
    private final class CommentScanner extends DocTreePathScanner<Void, Void> {
      private final Element declaration;
      private final DocCommentTree comment;
      private final Symbol symbol;
      private final String targetPath;
      private final Map<String, String> problems;

      CommentScanner(Element declaration, DocCommentTree comment, Symbol symbol, String targetPath, Map<String, String> problems) {
        this.declaration = declaration;
        this.comment = comment;
        this.symbol = symbol;
        this.targetPath = targetPath;
        this.problems = problems;
      }

      @Override public Void visitLink(LinkTree link, Void unused) {
        if (link.getReference() != null) {
          bind(link.getKind() == DocTree.Kind.LINK_PLAIN ? "linkplain" : "link", link.getReference());
        }
        return super.visitLink(link, unused);
      }

      @Override public Void visitSee(SeeTree tag, Void unused) {
        if (!tag.getReference().isEmpty() && tag.getReference().get(0) instanceof ReferenceTree) {
          bind("see", (ReferenceTree) tag.getReference().get(0));
        }
        return super.visitSee(tag, unused);
      }

      @Override public Void visitErroneous(ErroneousTree tree, Void unused) {
        // 错误树可保留作者的链接起始标记，但永远不具备发布目标。
        // An error tree can preserve the author's link opener but cannot have a publishable target.
        if (tree.getBody().stripLeading().matches("(?s)^(?:\\{@(?:link|linkplain)|@see)(?:\\s|\\}|$).*")) {
          reportReference("JAVADOC_REFERENCE_UNRESOLVED", "A Javadoc program reference has invalid syntax.", tree);
        }
        return null;
      }

      @Override public Void visitInheritDoc(InheritDocTree marker, Void unused) {
        if (declaration.getKind() != ElementKind.METHOD || !comment.getFirstSentence().contains(marker)) {
          problems.put("JAVADOC_INHERIT_UNSUPPORTED_CONTEXT", "Only direct explicit inheritance in a method summary can be expanded.");
        }
        return null;
      }

      /** 原生绑定后另核无签名重载与公开范围。 Checks signature-less overloads and visibility after native resolution. */
      private void bind(String tag, ReferenceTree reference) {
        String signature = reference.getSignature();
        // URI 片段在 Javadoc 里是阅读位置，不可作为 Java 成员身份。
        // A Javadoc URI fragment is a reading location, not a Java member identity.
        if (signature.contains("##")) {
          return;
        }
        DocTreePath referencePath = new DocTreePath(getCurrentPath(), reference);
        Element target = trees.getElement(referencePath);
        if (target == null) {
          reportReference("JAVADOC_REFERENCE_UNRESOLVED", "A Javadoc program reference could not be resolved.", reference);
          return;
        }
        int hash = signature.indexOf('#');
        if (target instanceof ExecutableElement && hash >= 0 && signature.indexOf('(', hash) < 0) {
          TypeElement owner = referencedOwner(signature.substring(0, hash));
          if (owner == null) {
            reportReference("JAVADOC_REFERENCE_UNRESOLVED", "A Javadoc program reference could not be resolved.", reference);
            return;
          }
          if (hasOverloads(owner, (ExecutableElement) target)) {
            reportReference("JAVADOC_REFERENCE_AMBIGUOUS",
                "A callable reference has multiple overloads and no explicit parameter signature.", reference);
            return;
          }
        }

        Symbol targetSymbol = publicSymbol(target);
        if (targetSymbol == null) {
          reportReference("JAVADOC_REFERENCE_OUTSIDE_PUBLIC_ARTIFACT",
              "A native reference points outside the current public artifact.", reference);
          return;
        }
        symbol.comment.references.add(new Reference(tag, targetSymbol.id));
      }

      /** 用同一词法根绑定限定类名；相对引用使用注释所在类。 Resolves an explicit owner in the same lexical scope or uses the enclosing type. */
      private TypeElement referencedOwner(String qualifier) {
        if (!qualifier.isEmpty()) {
          ReferenceTree owner = trees.getDocTreeFactory().newReferenceTree(qualifier);
          Element resolved = trees.getElement(new DocTreePath(getCurrentPath(), owner));
          return resolved instanceof TypeElement ? (TypeElement) resolved : null;
        }
        Element owner = declaration;
        while (owner != null && !(owner instanceof TypeElement)) {
          owner = owner.getEnclosingElement();
        }
        return (TypeElement) owner;
      }

      /** 构造器只看所属类型，方法使用编译器的可见成员集合。 Considers declared constructors and compiler-visible methods. */
      private boolean hasOverloads(TypeElement owner, ExecutableElement target) {
        List<? extends Element> members = target.getKind() == ElementKind.CONSTRUCTOR
            ? owner.getEnclosedElements() : elements.getAllMembers(owner);
        return members.stream()
            .filter(member -> member.getKind() == target.getKind() && member.getSimpleName().equals(target.getSimpleName()))
            .distinct().limit(2).count() > 1;
      }

      /** 同一声明中的多个引用错误按各自原生位置报告。 Reports each reference failure at its native position within the same declaration. */
      private void reportReference(String code, String message, DocTree reference) {
        CompilationUnitTree unit = getCurrentPath().getTreePath().getCompilationUnit();
        long offset = trees.getSourcePositions().getStartPosition(unit, comment, reference);
        Diagnostic diagnostic = new Diagnostic(code, message, targetPath);
        if (offset >= 0 && unit.getLineMap() != null) {
          diagnostic.line = unit.getLineMap().getLineNumber(offset);
          diagnostic.column = unit.getLineMap().getColumnNumber(offset);
        }
        artifact.diagnostics.add(diagnostic);
      }
    }
  }

  /** 摘要认定保留文本、直接来源或一个失败原因。 Carries the summary, its immediate donor, or a refusal reason. */
  private static final class Summary {
    final String text;
    final String donorId;
    final String problem;
    final String message;

    Summary(String text, String donorId, String problem, String message) {
      this.text = text;
      this.donorId = donorId;
      this.problem = problem;
      this.message = message;
    }

    static Summary problem(String code, String message) {
      return new Summary(null, null, code, message);
    }
  }

  /** 已验证的当前工件内引用。 A verified reference within the current artifact. */
  private static final class Reference {
    private final String tag;
    private final String targetSymbolId;

    Reference(String tag, String targetSymbolId) {
      this.tag = tag;
      this.targetSymbolId = targetSymbolId;
    }

    String toJson() {
      return "{\"tag\":" + jsonString(tag) + ",\"targetSymbolId\":" + jsonString(targetSymbolId) + "}";
    }
  }

  /** 面向公开产物且不暴露目标细节的诊断。 Public-safe diagnostic containing no external target details. */
  private static final class Diagnostic {
    private final String code;
    private final String message;
    private final String targetPath;
    long line;
    long column;

    Diagnostic(String code, String message, String targetPath) {
      this.code = code;
      this.message = message;
      this.targetPath = targetPath;
    }

    String toJson() {
      String position = line > 0 && column > 0 ? ",\"data\":{\"line\":" + line + ",\"column\":" + column + "}" : "";
      return "{\"code\":" + jsonString(code) + ",\"severity\":\"warning\",\"message\":" + jsonString(message)
          + ",\"targetPath\":" + jsonString(targetPath) + position + "}";
    }
  }

  private static final class Artifact {
    String generatedAt;
    final Map<String, Symbol> symbols = new LinkedHashMap<>();
    final List<Diagnostic> diagnostics = new ArrayList<>();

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
      builder.append("\"diagnostics\":[");
      for (int diagnostic = 0; diagnostic < diagnostics.size(); diagnostic += 1) {
        if (diagnostic > 0) {
          builder.append(",");
        }
        builder.append(diagnostics.get(diagnostic).toJson());
      }
      builder.append("]");
      builder.append("}");
      return builder.toString();
    }
  }


  /**
   * 编译器提供阅读名称和声明，既有公开标识沿用历史签名。
   * Compiler-backed labels and declarations leave established public identities on their legacy signatures.
   */
  private static final class DeclarationReading {
    String displayName;
    String declaration;
    String parentId;
    boolean unnamedModule;
    final List<String> relations = new ArrayList<>();

    /** 使用已收录外层元素的身份；外部类型关系只提供可阅读的名称。
     * Uses published owner identities and keeps external type relations readable by name.
     */
    static DeclarationReading of(Element element, Map<Element, Symbol> published, Types types) {
      DeclarationReading reading = new DeclarationReading();
      Element enclosing = element.getEnclosingElement();
      Symbol parent = published.get(enclosing);
      reading.parentId = parent == null ? null : parent.id;
      if (element instanceof ModuleElement) {
        ModuleElement module = (ModuleElement) element;
        reading.unnamedModule = module.isUnnamed();
        reading.displayName = module.getQualifiedName().toString();
        reading.declaration = reading.unnamedModule ? null : "module " + reading.displayName;
        return reading;
      }
      if (element instanceof PackageElement) {
        reading.displayName = ((PackageElement) element).getQualifiedName().toString();
        reading.declaration = reading.displayName.isEmpty() ? null : "package " + reading.displayName;
        return reading;
      }

      // 编译器的修饰符用于展示，与 ID 构造完全独立。Modifiers are display facts independent of IDs.
      String modifiers = element.getModifiers().stream().map(Modifier::toString).collect(Collectors.joining(" "));
      String prefix = modifiers.isEmpty() ? "" : modifiers + " ";
      if (element instanceof TypeElement) {
        TypeElement type = (TypeElement) element;
        reading.displayName = type.getSimpleName() + typeParameters(type.getTypeParameters(), false);
        String kind = type.getKind() == ElementKind.ANNOTATION_TYPE ? "@interface" : type.getKind().name().toLowerCase(Locale.ROOT);
        reading.declaration = prefix + kind + " " + type.getSimpleName() + typeParameters(type.getTypeParameters(), true);
        TypeMirror base = type.getSuperclass();
        List<? extends TypeMirror> interfaces = type.getInterfaces();
        if (type.getKind() == ElementKind.CLASS && base.getKind() != TypeKind.NONE
            && !"java.lang.Object".equals(base.toString())) {
          reading.relations.add(relation("base", base, published, types));
          reading.declaration += " extends " + base;
        }
        for (TypeMirror contract : interfaces) {
          reading.relations.add(relation("interface", contract, published, types));
        }
        if (!interfaces.isEmpty() && type.getKind() != ElementKind.ANNOTATION_TYPE) {
          reading.declaration += (type.getKind().isInterface() ? " extends " : " implements ")
              + interfaces.stream().map(TypeMirror::toString).collect(Collectors.joining(", "));
        }
        return reading;
      }

      if (element instanceof ExecutableElement) {
        ExecutableElement executable = (ExecutableElement) element;
        boolean constructor = executable.getKind() == ElementKind.CONSTRUCTOR;
        String name = constructor ? enclosing.getSimpleName().toString() : executable.getSimpleName().toString();
        List<? extends VariableElement> parameters = executable.getParameters();
        List<String> parameterTypes = new ArrayList<>();
        List<String> declarations = new ArrayList<>();
        for (int index = 0; index < parameters.size(); index += 1) {
          VariableElement parameter = parameters.get(index);
          String parameterType = parameter.asType().toString();
          // 变长参数在 JDK 中仍是数组镜像。Varargs retain an array type mirror in the JDK.
          if (executable.isVarArgs() && index + 1 == parameters.size() && parameterType.endsWith("[]")) {
            parameterType = parameterType.substring(0, parameterType.length() - 2) + "...";
          }
          parameterTypes.add(parameterType);
          declarations.add(parameterType + " " + parameter.getSimpleName());
        }
        String generics = typeParameters(executable.getTypeParameters(), true);
        reading.displayName = name + "(" + join(parameterTypes, ", ") + ")";
        reading.declaration = prefix + (generics.isEmpty() ? "" : generics + " ")
            + (constructor ? "" : executable.getReturnType() + " ") + name + "(" + join(declarations, ", ") + ")";
        if (!executable.getThrownTypes().isEmpty()) {
          reading.declaration += " throws "
              + executable.getThrownTypes().stream().map(TypeMirror::toString).collect(Collectors.joining(", "));
        }
        return reading;
      }

      reading.displayName = element.getSimpleName().toString();
      // 字段只呈现声明而不复制初始化表达式。Fields show their declarations without copying initializers.
      reading.declaration = element.getKind() == ElementKind.ENUM_CONSTANT
          ? reading.displayName : prefix + element.asType() + " " + reading.displayName;
      return reading;
    }

    /** 文本标签简写类型参数，声明保留上界。 Labels abbreviate type parameters; declarations retain their bounds. */
    private static String typeParameters(List<? extends TypeParameterElement> parameters, boolean includeBounds) {
      if (parameters.isEmpty()) return "";
      List<String> names = new ArrayList<>();
      for (TypeParameterElement parameter : parameters) {
        String bounds = parameter.getBounds().stream().map(TypeMirror::toString)
            .filter(bound -> !"java.lang.Object".equals(bound)).collect(Collectors.joining(" & "));
        names.add(parameter.getSimpleName() + (includeBounds && !bounds.isEmpty() ? " extends " + bounds : ""));
      }
      return "<" + join(names, ", ") + ">";
    }

    /** 使用真实元素绑定类型链接。 Uses the actual compiler element for type links. */
    private static String relation(String kind, TypeMirror mirror, Map<Element, Symbol> published, Types types) {
      Symbol target = published.get(types.asElement(mirror));
      return "{\"kind\":" + jsonString(kind) + ",\"label\":" + jsonString(mirror.toString())
          + (target == null ? "" : ",\"targetSymbolId\":" + jsonString(target.id)) + "}";
    }

    String toJson() {
      StringBuilder builder = new StringBuilder("{\"displayName\":").append(jsonString(displayName));
      if (declaration != null) builder.append(",\"declaration\":").append(jsonString(declaration));
      if (parentId != null) builder.append(",\"parentId\":").append(jsonString(parentId));
      if (unnamedModule) builder.append(",\"unnamedModule\":true");
      if (!relations.isEmpty()) builder.append(",\"typeRelations\":[").append(join(relations, ",")).append("]");
      return builder.append("}").toString();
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
    DeclarationReading reading;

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
      if (reading != null) builder.append(",\"reading\":").append(reading.toJson());
      builder.append("}");
      return builder.toString();
    }
  }

  private static final class Comment {
    String kind;
    String summary;
    String body;
    final List<Tag> tags = new ArrayList<>();
    final List<Reference> references = new ArrayList<>();
    String summaryInheritedFrom;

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
      if (!references.isEmpty()) {
        builder.append(",\"references\":[");
        for (int index = 0; index < references.size(); index += 1) {
          if (index > 0) {
            builder.append(",");
          }
          builder.append(references.get(index).toJson());
        }
        builder.append("]");
      }
      if (summaryInheritedFrom != null) {
        builder.append(",\"summaryInheritedFrom\":").append(jsonString(summaryInheritedFrom));
      }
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
