"""Give the public FB2 sort seeds a MIME carrier accepted by this Android picker."""
from argparse import ArgumentParser
from pathlib import Path
from xml.etree import ElementTree
from xml.sax.saxutils import escape
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile

parser = ArgumentParser(description=__doc__)
parser.add_argument("source", type=Path, help="Directory from shelf-sort.mjs")
parser.add_argument("destination", type=Path, help="New output directory for the five EPUBs")
parser.add_argument("--series", help="Optional common series; use ASCII for automated phone input")
args = parser.parse_args()
source, dest = args.source, args.destination
dest.mkdir(parents=True, exist_ok=True)
ns = {"fb": "http://www.gribuser.ru/xml/fictionbook/2.0"}
container = ('<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0">'
             '<rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')

def xhtml(title, body):
    return f'<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>{title}</title></head><body>{body}</body></html>'

for number in range(1, 6):
    root = ElementTree.parse(source / f"{number}.fb2").getroot()
    info = root.find("fb:description/fb:title-info", ns)
    title = escape(info.findtext("fb:book-title", namespaces=ns))
    series = escape(args.series or info.find("fb:sequence", ns).attrib["name"])
    author = escape(info.findtext("fb:author/fb:first-name", default="", namespaces=ns))
    sections = root.findall("fb:body/fb:section", ns)
    chapters = [(escape(s.findtext("fb:title/fb:p", namespaces=ns)), escape(s.findtext("fb:p", namespaces=ns))) for s in sections]
    assert len(chapters) == 10
    items = "".join(f'<item id="s{i}" href="s{i}.xhtml" media-type="application/xhtml+xml"/>' for i in range(1, 11))
    spine = "".join(f'<itemref idref="s{i}"/>' for i in range(1, 11))
    toc = "".join(f'<li><a href="s{i}.xhtml">{heading}</a></li>' for i, (heading, _) in enumerate(chapters, 1))
    authorship = f"<dc:creator>{author}</dc:creator>" if author else ""
    opf = f'''<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
  <dc:identifier id="id">atha-shelf-android-{number}</dc:identifier><dc:title>{title}</dc:title>{authorship}<dc:language>zh</dc:language>
  <meta property="dcterms:modified">2026-01-01T00:00:00Z</meta>
  <meta id="series" property="belongs-to-collection">{series}</meta><meta refines="#series" property="collection-type">series</meta>
</metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>{items}</manifest><spine>{spine}</spine></package>'''
    with ZipFile(dest / f"Atha Shelf Sort EPUB {number}.epub", "x", compression=ZIP_DEFLATED) as archive:
        archive.writestr("mimetype", "application/epub+zip", compress_type=ZIP_STORED)
        archive.writestr("META-INF/container.xml", container)
        archive.writestr("book.opf", opf)
        archive.writestr("nav.xhtml", xhtml(title, f'<nav epub:type="toc"><ol>{toc}</ol></nav>'))
        for i, (heading, paragraph) in enumerate(chapters, 1):
            archive.writestr(f"s{i}.xhtml", xhtml(heading, f"<h1>{heading}</h1><p>{paragraph}</p>"))
