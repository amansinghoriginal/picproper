"""Translate only the two digest-checked TFLite graphs in prepare.py."""

import struct
import subprocess


class Table:
    """Read the subset of FlatBuffers used by the pinned TFLite schema."""

    def __init__(self, data, pointer=0):
        self.data = data
        self.start = pointer + self.read(pointer)
        self.fields = self.start - self.read(self.start, "i")

    def read(self, offset, fmt="I"):
        return struct.unpack_from("<" + fmt, self.data, offset)[0]

    def field(self, index):
        offset = 4 + 2 * index
        if offset < self.read(self.fields, "H"):
            position = self.read(self.fields + offset, "H")
            if position:
                return self.start + position
        return None

    def number(self, index, fmt="i"):
        offset = self.field(index)
        return self.read(offset, fmt) if offset else 0

    def vector(self, index):
        pointer = self.field(index)
        start = pointer + self.read(pointer)
        return start + 4, self.read(start)

    def tables(self, index):
        start, count = self.vector(index)
        return [Table(self.data, start + i * 4) for i in range(count)]

    def integers(self, index):
        start, count = self.vector(index)
        return list(struct.unpack_from(f"<{count}i", self.data, start))

    def bytes(self, index):
        start, count = self.vector(index)
        return self.data[start:start + count]


def convert(data, protoc, schema):
    model = Table(data)
    graph, = model.tables(2)
    codes = [op.number(0, "B") for op in model.tables(1)]
    tensors = graph.tables(0)
    buffers = model.tables(4)
    shapes = [tensor.integers(0) for tensor in tensors]
    source, = graph.integers(1)
    outputs = graph.integers(2)
    lines = [
        'ir_version: 8 opset_import { version: 17 } producer_name: "PicProper"',
        'doc_string: "Modified from Google MediaPipe Face Landmarker float16 v1 '
        'by PicProper: ONNX translation, fixed batch, FP32 compute, internal NCHW. '
        'Apache-2.0; see accompanying notices."',
        'graph { name: "PicProper"',
    ]

    def node(op, inputs, output, **attrs):
        lines.append(f'node {{ op_type: "{op}" output: "{output}"')
        for item in inputs:
            lines.append(f'input: "{item}"')
        for key, value in attrs.items():
            if isinstance(value, list):
                attr = f"INTS ints: {value}"
            elif isinstance(value, str):
                attr = f'STRING s: "{value}"'
            else:
                attr = f"INT i: {value}"
            lines.append(f'attribute {{ name: "{key}" type: {attr} }}')
        lines.append("}")

    def constant(name, shape, dtype, raw):
        escaped = "".join(f"\\x{v:02x}" for v in raw)
        lines.append(f'initializer {{ name: "{name}" dims: {shape} '
                     f'data_type: {dtype} raw_data: "{escaped}" }}')

    def original(index):
        return buffers[tensors[index].number(2)].bytes(0)

    def boundary(index, kind):
        name = tensors[index].bytes(3).decode()
        dims = " ".join(f"dim {{ dim_value: {n} }}" for n in shapes[index])
        lines.append(f'{kind} {{ name: "{name}" type {{ tensor_type {{ '
                     f'elem_type: 1 shape {{ {dims} }} }} }} }}')
        return name

    node("Transpose", [boundary(source, "input")], source, perm=[0, 3, 1, 2])
    for operator in graph.tables(3):
        code = codes[operator.number(0)]
        inputs = operator.integers(1)
        x = inputs[0]
        y, = operator.integers(2)
        if code == 6:  # DEQUANTIZE of a constant FP16 tensor
            constant(x, shapes[x], 10, original(x))
            node("Cast", [x], y, to=1)
        elif code in (3, 4, 17):
            options = Table(data, operator.field(4))
            attrs = dict(strides=[options.number(2), options.number(1)],
                         auto_pad="VALID" if options.number(0, "B") else "SAME_UPPER")
            if code == 17:
                node("MaxPool", [x], y, kernel_shape=[options.number(4), options.number(3)], **attrs)
            else:
                _, weights, bias = inputs
                # OHWI for Conv; 1HWO for depthwise with multiplier one.
                perm = [0, 3, 1, 2] if code == 3 else [3, 0, 1, 2]
                node("Transpose", [weights], f"w{y}", perm=perm)
                groups = 1 if code == 3 else shapes[x][3]
                node("Conv", [x, f"w{y}", bias], y, group=groups, **attrs)
        elif code == 54:
            node("Transpose", [inputs[1]], f"s{y}", perm=[2, 0, 1])
            node("PRelu", [x, f"s{y}"], y)
        elif code == 34:
            pairs = struct.unpack("<8i", original(inputs[1]))
            pads = [pairs[i] for i in (0, 6, 2, 4, 1, 7, 3, 5)]
            constant(f"p{y}", [8], 7, struct.pack("<8q", *pads))
            node("Pad", [x, f"p{y}"], y)
        elif code == 22:
            node("Transpose", [x], f"t{y}", perm=[0, 2, 3, 1])
            dims = shapes[y]
            constant(f"d{y}", [len(dims)], 7, struct.pack(f"<{len(dims)}q", *dims))
            node("Reshape", [f"t{y}", f"d{y}"], y)
        elif code == 2:
            node("Concat", inputs, y, axis=Table(data, operator.field(4)).number(0))
        else:
            node({0: "Add", 19: "Relu", 14: "Sigmoid"}[code], inputs, y)

    for index in outputs:
        name = boundary(index, "output")
        if len(shapes[index]) == 4:
            node("Transpose", [index], name, perm=[0, 2, 3, 1])
        else:
            node("Identity", [index], name)
    lines.append("}")
    return subprocess.check_output(
        [protoc, "--encode=onnx.ModelProto", schema],
        input="\n".join(lines).encode(),
    )
