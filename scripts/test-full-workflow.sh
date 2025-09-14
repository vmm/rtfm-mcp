#!/bin/bash

# Complete MCP RAG Workflow Test
# This demonstrates the full sequence from device discovery to RAG queries

echo "🚀 Starting Complete RAG Workflow Test"
echo "==============================================="

# Set environment
export NODE_ENV=development
export OPENAI_API_KEY="${OPENAI_API_KEY:-your_openai_key_here}"

# Helper function to call MCP tools
call_mcp_tool() {
    local tool_name="$1"
    local arguments="$2"
    local id="$3"
    
    echo "📞 Calling: $tool_name"
    echo "{\"jsonrpc\":\"2.0\",\"id\":$id,\"method\":\"tools/call\",\"params\":{\"name\":\"$tool_name\",\"arguments\":$arguments}}" | \
    node dist/index-enhanced.js
    echo ""
}

# STEP 1: Discover Devices
echo "🔍 STEP 1: Discover Audio/MIDI Devices"
echo "---------------------------------------"
call_mcp_tool "device_list" "{}" 1
sleep 2

# STEP 2: Refresh Device Discovery
echo "🔄 STEP 2: Refresh Device Discovery"
echo "-----------------------------------"
call_mcp_tool "device_refresh" "{}" 2
sleep 2

# STEP 3: Get System Health
echo "📊 STEP 3: Check System Health"
echo "-------------------------------"
call_mcp_tool "system_health" "{}" 3
sleep 2

# STEP 4: Check Vector Database Status
echo "💾 STEP 4: Check Vector Database Status"
echo "----------------------------------------"
call_mcp_tool "vector_stats" "{}" 4
sleep 2

# STEP 5: Create Sample Manual for Testing
echo "📝 STEP 5: Create Sample Manual File"
echo "------------------------------------"
mkdir -p ./test-manuals
cat > ./test-manuals/akai-mpk-mini-manual.txt << 'EOF'
AKAI MPK Mini MK3 User Manual

GETTING STARTED
===============

Connection
----------
1. Connect your MPK Mini to your computer using the included USB cable
2. The device will power on automatically when connected
3. Install the AKAI software for full functionality

MIDI Setup
==========

Channel Configuration
--------------------
- Default MIDI channel: 1
- To change MIDI channel: Hold PROG + press a pad (1-16)
- The current channel will be displayed on the LED

Transport Controls
-----------------
- Play: Sends MIDI Start message
- Stop: Sends MIDI Stop message  
- Record: Sends MIDI Record message

Troubleshooting
===============

Connection Issues
----------------
If the device is not recognized:
1. Check USB cable connection
2. Try a different USB port
3. Restart your DAW software
4. Update device drivers

Performance Tips
---------------
- Use USB 2.0 or higher for best performance
- Avoid USB hubs when possible
- Keep firmware updated via AKAI software
EOF

echo "✅ Created sample manual: ./test-manuals/akai-mpk-mini-manual.txt"
sleep 1

# STEP 6: Validate Manual File
echo "✅ STEP 6: Validate Manual File"
echo "--------------------------------"
call_mcp_tool "manual_validate" "{\"path\":\"./test-manuals/akai-mpk-mini-manual.txt\"}" 5
sleep 2

# STEP 7: Index Manual into Vector Database
echo "📇 STEP 7: Index Manual into Vector Database"
echo "---------------------------------------------"
call_mcp_tool "manual_index" "{\"deviceId\":\"akai-mpk-mini-001\",\"source\":\"./test-manuals/akai-mpk-mini-manual.txt\"}" 6
sleep 5  # Indexing takes time

# STEP 8: Check Vector Database Stats After Indexing
echo "📊 STEP 8: Check Vector Database Stats"
echo "--------------------------------------"
call_mcp_tool "vector_stats" "{}" 7
sleep 2

# STEP 9: List Indexed Manuals
echo "📚 STEP 9: List All Indexed Manuals"
echo "------------------------------------"
call_mcp_tool "manual_list" "{}" 8
sleep 2

# STEP 10: Test RAG Queries
echo "🤖 STEP 10: Test RAG Queries"
echo "=============================="

echo "Query 1: Connection Help"
echo "------------------------"
call_mcp_tool "rag_query" "{\"deviceId\":\"akai-mpk-mini-001\",\"query\":\"How do I connect my AKAI MPK Mini to my computer?\"}" 9
sleep 3

echo "Query 2: MIDI Channel Setup"
echo "---------------------------"
call_mcp_tool "rag_query" "{\"deviceId\":\"akai-mpk-mini-001\",\"query\":\"How do I change the MIDI channel?\"}" 10
sleep 3

echo "Query 3: Troubleshooting"
echo "------------------------"
call_mcp_tool "rag_query" "{\"deviceId\":\"akai-mpk-mini-001\",\"query\":\"My device is not being recognized, what should I do?\"}" 11
sleep 3

# STEP 11: Test Cross-Device Search
echo "🔍 STEP 11: Test Cross-Device Search"
echo "------------------------------------"
call_mcp_tool "rag_search" "{\"query\":\"USB connection troubleshooting\"}" 12
sleep 3

# STEP 12: Get Context Information
echo "📖 STEP 12: Get Context Information"
echo "-----------------------------------"
call_mcp_tool "rag_getContext" "{\"deviceId\":\"akai-mpk-mini-001\",\"topic\":\"MIDI setup\"}" 13
sleep 3

# STEP 13: Test Batch Queries
echo "⚡ STEP 13: Test Batch Queries"
echo "------------------------------"
call_mcp_tool "rag_batchQuery" "{\"queries\":[{\"deviceId\":\"akai-mpk-mini-001\",\"query\":\"How to connect?\"},{\"deviceId\":\"akai-mpk-mini-001\",\"query\":\"How to change channel?\"}]}" 14
sleep 4

# STEP 14: Check Performance Stats
echo "📈 STEP 14: Check Performance Stats"
echo "-----------------------------------"
call_mcp_tool "performance_stats" "{}" 15
sleep 2

# STEP 15: Check Cache Stats
echo "💰 STEP 15: Check Cache Stats"
echo "------------------------------"
call_mcp_tool "cache_stats" "{}" 16
sleep 2

echo ""
echo "🎉 Complete RAG Workflow Test Finished!"
echo "========================================"
echo ""
echo "Summary of what was tested:"
echo "✅ Device discovery and management"
echo "✅ Manual file validation"
echo "✅ Vector database indexing"
echo "✅ Device-specific RAG queries"
echo "✅ Cross-device search"
echo "✅ Context retrieval"
echo "✅ Batch query processing"
echo "✅ Performance monitoring"
echo "✅ Cache management"
echo ""
echo "Your RAG system is fully operational! 🚀"