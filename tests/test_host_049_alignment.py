from __future__ import annotations

import copy
import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from unittest import mock
import zipfile

from scripts import verify_host_reference_alignment as alignment
from tests import test_txt2img_translation as translation
from tests.test_current_host_alignment import moss_graph
from tests.test_host_046_alignment import renumber_links, with_enhancer, write_archive


HOST_049 = alignment.ROOT / "tests/fixtures/host_049_alignment_contract.json"
MODERN = alignment.HOST_046_ENHANCERS
# Widget order of the published templates: V1 lists seed before presence_penalty, V2 after it.
V1_WIDGETS = ["", 4096, "on", 1, 20, 0.95, 0, 1, 0, 1.5, True, True, "auto"]
V2_WIDGETS = ["", 4096, "on", 1, 20, 0.95, 0, 1, 1.5, 0, True, True, "auto"]
NAMED = {"max_length": 4096, "sampling_mode.seed": 0, "sampling_mode.presence_penalty": 1.5}
KREA_WIDGETS = ["", 512, "on", 0.7, 64, 0.95, 0.05, 1.05, 0, 0, True, True]

TEXTGEN_049 = b'''
class TextGenerateV2(io.ComfyNode):
    @classmethod
    def define_schema(cls):
        sampling_options = [
            io.DynamicCombo.Option(key="on", inputs=[io.Float.Input("temperature", default=0.7)]),
            io.DynamicCombo.Option(key="off", inputs=[]),
        ]
        return io.Schema(node_id="TextGenerateV2", inputs=[
            io.Clip.Input("clip"),
            io.Boolean.Input("thinking", optional=True),
            io.DynamicCombo.Input("sampling_mode", options=sampling_options),
        ])
'''


def enhancer_workflow(kind: str, widgets: list, *, named: dict | None = None, image: str = "image") -> dict:
    """Smallest subgraph with one enhancer, its three inputs, one consumer and one subgraph output."""

    def node(key: int, node_type: str, values: list, inputs: tuple = ()) -> dict:
        return {"id": key, "type": node_type, "widgets_values": list(values),
                "inputs": [{"name": name, "link": link} for name, link in inputs]}

    enhancer = node(5, kind, widgets, (("clip", 1), ("prompt", 2), (image, 3)))
    enhancer["properties"] = {"Node name for S&R": kind}
    if named is not None:
        enhancer["widgets_values_named"] = dict(named)
    fields = ("id", "origin_id", "origin_slot", "target_id", "target_slot")
    links = [dict(zip(fields, row, strict=True)) for row in (
        (1, 1, 0, 5, 0), (2, 2, 0, 5, 1), (3, -10, 0, 5, 2), (4, 5, 0, 6, 0), (5, 6, 0, -20, 0))]
    subgraph = {"id": "sg", "inputNode": {"id": -10}, "outputNode": {"id": -20},
                "inputs": [{"name": "image", "type": "IMAGE"}], "outputs": [{"name": "text", "type": "STRING"}],
                "nodes": [node(1, "CLIPLoader", ["encoder"]), node(2, "PrimitiveStringMultiline", ["prompt"]),
                          enhancer, node(6, "PreviewAny", [], (("source", 4),))],
                "links": links}
    return {"definitions": {"subgraphs": [subgraph]}, "nodes": [], "links": []}


def _inner(workflow: dict) -> dict:
    return workflow["definitions"]["subgraphs"][0]


def qwen_pair(widgets: list = V2_WIDGETS, named: dict = NAMED) -> tuple[dict, dict]:
    return (enhancer_workflow("TextGenerate", V1_WIDGETS, named=NAMED),
            enhancer_workflow("TextGenerateV2", widgets, named=named, image="images.image1"))


def synthetic_sources() -> tuple[dict, dict]:
    blobs = {("core", "comfyui_version.py"): b'__version__ = "0.49.0"\n',
             ("core", "requirements.txt"): b"comfyui-frontend-package==1.62.3\n",
             ("frontend", "package.json"): b'{"version": "1.63.0"}'}
    contract = {
        "sources": {"core": {"revision": "a" * 40, "version": "0.49.0"},
                    "frontend": {"revision": "b" * 40, "version": "1.63.0"}},
        "core_components": {"comfyui-frontend-package": "1.62.3"},
        "source_artifacts": [{"source": source, "path": path, "bytes": len(raw),
                              "sha256": hashlib.sha256(raw).hexdigest()} for (source, path), raw in blobs.items()],
    }
    return contract, blobs


class Host049ContractTests(unittest.TestCase):
    def setUp(self) -> None:
        (alignment.ROOT / ".tmp").mkdir(exist_ok=True)
        self.directory = tempfile.TemporaryDirectory(dir=alignment.ROOT / ".tmp")
        self.addCleanup(self.directory.cleanup)

    def _load_mutated(self, mutate) -> None:
        data = json.loads(HOST_049.read_bytes())
        mutate(data)
        path = Path(self.directory.name) / "contract.json"
        path.write_text(json.dumps(data), encoding="utf-8")
        alignment.load_contract(path)

    def test_contract_pins_the_exact_host_subjects(self) -> None:
        contract = alignment.load_contract(HOST_049)
        self.assertEqual(contract["schema_version"], "host-049-alignment-v1")
        self.assertEqual(contract["scope"], "source-contract-only")
        self.assertEqual(contract["sources"], {
            "core": {"version": "0.49.0", "revision": "3e5ff5a1de4ba9e0718c35464f28e4093ae1f0c7"},  # pragma: allowlist secret - public Git commit id
            "frontend": {"version": "1.63.0", "revision": "f139c90ddbb00255dc312dc386aeea0af560311e"},  # pragma: allowlist secret - public Git commit id
            "frontend_core_package": {"version": "1.62.3", "revision": "fd07b73339fec72623c7a46e6719907395c644a7"},  # pragma: allowlist secret - public Git commit id
        })
        self.assertEqual(contract["core_components"]["comfyui-frontend-package"], "1.62.3")
        self.assertEqual(contract["core_components"]["comfyui-workflow-templates"], "0.11.142")
        self.assertEqual(contract["template_components"]["comfyui-workflow-templates-core"], "0.3.430")
        self.assertEqual(contract["template_components"]["comfyui-workflow-templates-json"], "0.1.165")
        self.assertEqual({item["name"]: item["sha256"] for item in contract["distributions"]}, {
            "comfyui-workflow-templates": "a7cb5fbab1c4851ea38c8a24ac5e4be28d1f8060d1c21a212bfb43a2ce11e649",  # pragma: allowlist secret - public wheel digest
            "comfyui-workflow-templates-core": "27e5273e1eb57a9dc2807f0a8be65c0e645acd39c1d91eb38a1ec2d00ef4ac47",  # pragma: allowlist secret - public wheel digest
            "comfyui-workflow-templates-json": "4b2997c76b59ea75ebb430d60bc011860d0532ab77f17a7041fdf8258d44ebff",  # pragma: allowlist secret - public wheel digest
        })
        previous = alignment.load_contract(alignment.HOST_046_CONTRACT_PATH)
        baseline, = (item for item in previous["distributions"] if item["name"].endswith("-json"))
        self.assertEqual(contract["baseline_distribution"], baseline)
        self.assertEqual([len(contract["gallery_delta"][key]) for key in ("added", "removed", "changed")], [86, 0, 350])

    def test_contract_classifies_every_admitted_difference_by_pointer(self) -> None:
        contract = alignment.load_contract(HOST_049)
        legacy = contract["legacy_changes"]
        krea2 = legacy.pop("krea2_turbo")
        self.assertEqual(len(legacy), 10)
        self.assertTrue(all(changes == [] for changes in legacy.values()))
        moss, qwen = contract["moss_changes"], contract["qwen_changes"]
        self.assertEqual((moss["base"], moss["sft"]), ([], []))
        for rows in (krea2, moss["base_layout"], moss["sft_layout"], qwen["txt2img"], qwen["edit"]):
            self.assertEqual([(row["pointer"], row["classification"]) for row in rows],
                             [("/subgraphs/0/nodes/enhancer", "enhancer-node-class")])
        self.assertEqual({item["graph_contract"]["prompt_path"][-1] for item in contract["moss_templates"].values()},
                         {"TextGenerateV2"})
        self.assertEqual([item["graph_contract"]["enhanced_prompt"] for item in contract["qwen_templates"].values()],
                         [["TextGenerateV2", 0], ["TextGenerateV2", 0]])
        enhancer = contract["enhancer_contract"]
        self.assertEqual(enhancer["krea2_enhancer"], "TextGenerateV2")
        self.assertEqual(enhancer["core"]["deprecated"], {"TextGenerate": "TextGenerateV2"})
        self.assertIn(["TextGenerate", "TextGenerateV2"], enhancer["core"]["replacements"])

    def test_source_sample_requires_the_new_seams_and_refuses_retired_paths(self) -> None:
        contract = alignment.load_contract(HOST_049)
        sampled = {(item["source"], item["path"]) for item in contract["source_artifacts"]}
        self.assertTrue(alignment.REQUIRED_049_SOURCES <= sampled)
        self.assertFalse(alignment.RETIRED_049_SOURCES & sampled)

        def drop(source: str, path: str):
            def mutate(data: dict) -> None:
                data["source_artifacts"] = [item for item in data["source_artifacts"]
                                            if (item["source"], item["path"]) != (source, path)]
            return mutate

        def add_retired(data: dict) -> None:
            data["source_artifacts"].append({"source": "frontend_core_package", "bytes": 1, "sha256": "0" * 64,
                                             "path": "src/services/extensionService.ts"})

        for label, mutate in (("retired", add_retired), ("core seam", drop("core", "main.py")),
                              ("moved seam", drop("frontend_core_package", "packages/api-client/src/executionTypes.ts"))):
            with self.subTest(label), self.assertRaisesRegex(ValueError, "omits a consumed seam"):
                self._load_mutated(mutate)

    def test_a_wrong_commit_is_refused(self) -> None:
        contract, blobs = synthetic_sources()
        pinned = {"core": "a" * 40, "frontend": "b" * 40}

        def reader(root: Path, revision: str, path: str) -> bytes:
            if revision != pinned[root.name]:
                raise ValueError("Pinned Git blob object is unavailable or invalid.")
            return blobs[(root.name, path)]

        roots = {"core": Path("core"), "frontend": Path("frontend")}
        with mock.patch.object(alignment, "read_pinned_git_blob", reader):
            self.assertEqual(alignment.verify_sources(contract, roots), 3)
            contract["sources"]["core"]["revision"] = "c" * 40
            with self.assertRaisesRegex(ValueError, "Pinned Git blob object"):
                alignment.verify_sources(contract, roots)

    def test_a_wrong_version_or_source_byte_is_refused(self) -> None:
        contract, blobs = synthetic_sources()

        def reader(source: str, path: str) -> bytes:
            return blobs[(source, path)]

        self.assertEqual(alignment.verify_sources(contract, {}, blob_reader=reader), 3)
        for message, mutate in (
            ("Core version drifted", lambda data: data["sources"]["core"].update(version="0.46.0")),
            ("Frontend version drifted", lambda data: data["sources"]["frontend"].update(version="1.61.8")),
            ("Core component version drifted",
             lambda data: data["core_components"].update({"comfyui-frontend-package": "1.59.11"})),
            ("artifact bytes drifted", lambda data: data["source_artifacts"][0].update(sha256="0" * 64)),
        ):
            changed = copy.deepcopy(contract)
            mutate(changed)
            with self.subTest(message), self.assertRaisesRegex(ValueError, message):
                alignment.verify_sources(changed, {}, blob_reader=reader)

    def test_a_wrong_wheel_hash_is_refused(self) -> None:
        path = Path(self.directory.name) / "one.whl"
        write_archive(path, {"a.json": {}})
        raw = path.read_bytes()
        identity = {"bytes": len(raw), "sha256": hashlib.sha256(raw).hexdigest()}
        alignment.read_distribution(path, identity).close()
        with self.assertRaisesRegex(ValueError, "artifact bytes drifted"):
            alignment.read_distribution(path, {**identity, "sha256": "0" * 64})

    def test_a_krea2_enhancer_back_on_v1_is_refused(self) -> None:
        def mutate(data: dict) -> None:
            data["enhancer_contract"]["krea2_enhancer"] = "TextGenerate"

        with self.assertRaisesRegex(ValueError, "TextGenerateV2 migration trigger"):
            self._load_mutated(mutate)

    def test_an_unregistered_v2_is_refused(self) -> None:
        def mutate(data: dict) -> None:
            data["enhancer_contract"]["core"]["registered"].remove("TextGenerateV2")

        with self.assertRaisesRegex(ValueError, "TextGenerateV2 migration trigger"):
            self._load_mutated(mutate)

    def test_an_unlisted_enhancer_class_is_refused(self) -> None:
        graph = with_enhancer(moss_graph("base"), "TextGenerateV3", image_input="images.image1")
        with self.assertRaisesRegex(ValueError, "Unexpected MOSS graph role"):
            alignment.summarize_moss_graph(graph, enhancers=MODERN)
        with self.assertRaisesRegex(ValueError, "enhancer identity"):
            alignment.summarize_moss_changes(with_enhancer(moss_graph("base"), "TextGenerate"), graph, strict=True)

    def test_a_changed_prompt_clip_or_image_route_is_refused(self) -> None:
        for label, index, field, value in (("clip", 0, "origin_id", 2), ("prompt", 1, "origin_id", 1),
                                           ("image", 2, "origin_slot", 1)):
            before, after = qwen_pair()
            _inner(after)["links"][index][field] = value
            with self.subTest(label), self.assertRaisesRegex(ValueError, "Unclassified enhancer change"):
                alignment.summarize_enhancer_migration(before, after, widgets_rule="sampling-swap")

    def test_a_sampling_value_hidden_in_the_qwen_swap_is_refused(self) -> None:
        rows = alignment.summarize_enhancer_migration(*qwen_pair(), widgets_rule="sampling-swap")
        self.assertEqual([row["classification"] for row in rows], ["enhancer-node-class"])
        hidden = {
            "penalty": qwen_pair(V2_WIDGETS[:8] + [1.4, 0] + V2_WIDGETS[10:]),
            "seed": qwen_pair(V2_WIDGETS[:8] + [1.5, 7] + V2_WIDGETS[10:]),
            "not swapped": qwen_pair(list(V1_WIDGETS)),
            "renamed value": qwen_pair(named={**NAMED, "sampling_mode.seed": 7}),
        }
        for label, pair in hidden.items():
            with self.subTest(label), self.assertRaisesRegex(ValueError, "Unclassified enhancer change"):
                alignment.summarize_enhancer_migration(*pair, widgets_rule="sampling-swap")

    def test_krea2_admits_only_the_appended_mtp(self) -> None:
        before = enhancer_workflow("TextGenerate", KREA_WIDGETS)
        after = enhancer_workflow("TextGenerateV2", KREA_WIDGETS + ["auto"], image="images.image1")
        self.assertEqual(len(alignment.summarize_enhancer_migration(before, after, widgets_rule="mtp-appended")), 1)
        changed = enhancer_workflow("TextGenerateV2", KREA_WIDGETS + ["off"], image="images.image1")
        with self.assertRaisesRegex(ValueError, "Unclassified enhancer change"):
            alignment.summarize_enhancer_migration(before, changed, widgets_rule="mtp-appended")

    def test_a_changed_node_or_output_route_beside_the_enhancer_is_refused(self) -> None:
        for label, message, mutate in (
            ("loader value", "beside the enhancer",
             lambda graph: graph["nodes"][0].update(widgets_values=["other"])),
            ("added node", "beside the enhancer",
             lambda graph: graph["nodes"].append({"id": 9, "type": "KSampler", "inputs": [], "widgets_values": []})),
            ("second output", "enhancer output route",
             lambda graph: graph["links"][4].update(origin_id=5, origin_slot=1)),
        ):
            before, after = qwen_pair()
            mutate(_inner(after))
            with self.subTest(label), self.assertRaisesRegex(ValueError, message):
                alignment.summarize_enhancer_migration(before, after, widgets_rule="sampling-swap")

    def test_a_resaved_legacy_template_may_move_but_not_change(self) -> None:
        before = enhancer_workflow("TextGenerate", V1_WIDGETS)
        after = renumber_links(before, 100)
        _inner(after)["nodes"].append({"id": 50, "type": "MarkdownNote", "widgets_values": ["note"]})
        _inner(after)["nodes"][0]["pos"] = [1, 2]
        self.assertEqual(alignment.summarize_unchanged_template(before, after), [])
        next(node for node in _inner(after)["nodes"] if node["id"] == 1)["widgets_values"] = ["other"]
        with self.assertRaisesRegex(ValueError, "Unclassified legacy"):
            alignment.summarize_unchanged_template(before, after)

    def test_an_unclassified_gallery_member_is_refused(self) -> None:
        contract = json.loads(HOST_049.read_bytes())
        contract.update(legacy_templates=[], legacy_changes={}, moss_templates={}, moss_changes={},
                        qwen_templates={}, qwen_changes={},
                        gallery_delta={"added": [], "removed": [], "changed": []})
        before_path = Path(self.directory.name) / "before.whl"
        after_path = Path(self.directory.name) / "after.whl"
        write_archive(before_path, {"graph.json": {}})
        write_archive(after_path, {"graph.json": {}, "extra.json": {}})
        with zipfile.ZipFile(before_path) as before, zipfile.ZipFile(after_path) as after:
            with self.assertRaisesRegex(ValueError, "Unclassified gallery member delta"):
                alignment.verify_template_delta(contract, before, after)
            contract["gallery_delta"]["added"] = [{"member": "extra.json", "classification": "reference-only"}]
            alignment.verify_template_delta(contract, before, after)

    def test_v2_is_refused_under_the_oldest_schema(self) -> None:
        before = enhancer_workflow("TextGenerate", KREA_WIDGETS)
        after = enhancer_workflow("TextGenerateV2", KREA_WIDGETS + ["auto"], image="images.image1")
        with self.assertRaisesRegex(ValueError, "(?i)legacy"):
            alignment.summarize_legacy_changes("krea2_turbo", before, after)
        with self.assertRaisesRegex(ValueError, "Unexpected MOSS graph role"):
            alignment.summarize_moss_graph(with_enhancer(moss_graph("base"), "TextGenerateV2"))

    def test_moss_reference_routes_are_exact_per_mode(self) -> None:
        routes = alignment.MOSS_049_ROUTES
        base = with_enhancer(moss_graph("base"), "TextGenerateV2")
        alignment.summarize_moss_graph(base, enhancers=MODERN, route=routes["base"])
        for mode in ("base_layout", "sft_layout"):
            with self.subTest(mode), self.assertRaises(ValueError):
                alignment.summarize_moss_graph(base, enhancers=MODERN, route=routes[mode])
        layout = with_enhancer(moss_graph("sft_layout"), "TextGenerateV2", image_input="videos.video1")
        _inner(layout)["inputs"][-1]["name"] = "video"
        self.assertTrue(alignment.summarize_moss_graph(layout, enhancers=MODERN, route=routes["sft_layout"])["layout"])
        with self.assertRaises(ValueError):
            alignment.summarize_moss_graph(layout, enhancers=MODERN, route=routes["base_layout"])

    def test_published_media_renames_apply_to_049_only(self) -> None:
        before = with_enhancer(moss_graph("sft"), "TextGenerate", image_input="video")
        after = with_enhancer(moss_graph("sft"), "TextGenerateV2", image_input="videos.video1")
        rows = alignment.summarize_moss_changes(before, after, strict=True)
        self.assertEqual([row["classification"] for row in rows], ["enhancer-node-class"])
        with self.assertRaisesRegex(ValueError, "Unclassified MOSS enhancer change"):
            alignment.summarize_moss_changes(before, after)

    def test_every_linked_media_input_is_pinned_per_member(self) -> None:
        workflow = enhancer_workflow("TextGenerateV2", V2_WIDGETS, image="images.image1")
        self.assertEqual(alignment.summarize_enhancer_media(workflow), [["images.image1", "image"]])
        alignment._check_enhancer_media("moss_base", workflow)
        _inner(workflow)["nodes"][2]["inputs"].append({"name": "images.image2", "link": 6})
        _inner(workflow)["links"].append(
            {"id": 6, "origin_id": 1, "origin_slot": 0, "target_id": 5, "target_slot": 3})
        for member in ("moss_base", "krea2_turbo", "qwen_edit"):
            with self.subTest(member), self.assertRaisesRegex(ValueError, "media route"):
                alignment._check_enhancer_media(member, workflow)

    def test_enhancer_inputs_are_read_from_source_by_syntax_tree(self) -> None:
        self.assertEqual(alignment.summarize_enhancer_inputs(TEXTGEN_049), {
            "inputs": [{"name": "clip", "required": True}, {"name": "thinking", "required": False},
                       {"name": "sampling_mode", "required": True}],
            "sampling_mode": {"on": [{"name": "temperature", "required": True}], "off": []},
        })
        with self.assertRaisesRegex(ValueError, "Unreadable"):
            alignment.summarize_enhancer_inputs(TEXTGEN_049.replace(b'"clip"', b"name"))

    def test_enhancer_nodes_match_the_pinned_text_generate_v2_inputs(self) -> None:
        enhancer = alignment.load_contract(HOST_049)["enhancer_contract"]
        case = translation.Txt2ImgTranslationTests()
        host = translation._host_node_class(translation._text_generate_schema(v2=True))
        self.assertEqual(set(translation._ENHANCED_PROFILES), {"krea2_turbo", "ernie_image", "ernie_image_turbo"})
        for profile in translation._ENHANCED_PROFILES:
            node, = case._enhancer_nodes(case._translate_enhanced_workflow(profile, {"TextGenerateV2": host}))
            with self.subTest(profile):
                self.assertEqual(node["class_type"], "TextGenerateV2")
                options = enhancer["sampling_mode"][node["inputs"]["sampling_mode"]]
                rows = enhancer["v2_inputs"] + [{**row, "name": f"sampling_mode.{row['name']}"} for row in options]
                sent = set(node["inputs"])
                self.assertLessEqual(sent, {row["name"] for row in rows})
                self.assertLessEqual({row["name"] for row in rows if row["required"]}, sent)

    def test_older_contracts_still_load(self) -> None:
        for path, schema in ((alignment.CONTRACT_PATH, "host-reference-alignment-v1"),
                             (alignment.MOSS_CONTRACT_PATH, "host-moss-alignment-v1"),
                             (alignment.HOST_046_CONTRACT_PATH, "host-046-alignment-v1")):
            with self.subTest(schema):
                self.assertEqual(alignment.load_contract(path)["schema_version"], schema)


if __name__ == "__main__":
    unittest.main()
